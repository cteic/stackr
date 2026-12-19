import { bytesToHex, concatBytes, isAddress, isHex, keccak256, toBytes, type Hex } from 'viem';
import { z } from 'zod';

import { safeFetch } from './fetch-wrapper.js';
import {
  HYPERLIQUID_EXCHANGE_URL,
  type HyperliquidCancelAction,
  type HyperliquidLimitOrderAction,
} from './hyperliquid.js';
import { parseOrThrow } from './validate.js';

/**
 * Non-custodial Hyperliquid L1 EIP-712 signing & submission helpers.
 *
 * Hyperliquid L1 actions (`order`, `cancel`) are hashed with canonical msgpack
 * encoding + 8-byte big-endian nonce + vault flag, then signed via EIP-712
 * phantom-agent typed data (`Exchange` / `Agent`, chainId 1337).
 *
 * User-signed actions (such as `approveBuilderFee`) use standard Arbitrum
 * EIP-712 typed data (`HyperliquidSignTransaction`).
 */
export const HYPERLIQUID_TESTNET_EXCHANGE_URL = 'https://api.hyperliquid-testnet.xyz/exchange';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as const;
const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const SIGNATURE_HEX_RE = /^0x[0-9a-fA-F]{130}$/;

export type HyperliquidL1Action = HyperliquidLimitOrderAction | HyperliquidCancelAction;

/** Any L1 action shape Hyperliquid hashes the same way, such as `scheduleCancel`. */
export interface HyperliquidGenericL1Action {
  type: string;
  [key: string]: unknown;
}

export type HyperliquidHashableAction = HyperliquidL1Action | HyperliquidGenericL1Action;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toLowerAddressHex(address: string, message: string): Hex {
  const lower = address.trim().toLowerCase();
  if (!isAddress(lower, { strict: false }) || !isHex(lower)) {
    throw new Error(message);
  }
  return lower;
}

export interface HyperliquidSplitSignature {
  r: Hex;
  s: Hex;
  v: 27 | 28;
}

export interface HyperliquidAgentTypedData {
  domain: {
    name: 'Exchange';
    version: '1';
    chainId: 1337;
    verifyingContract: typeof ZERO_ADDRESS;
  };
  types: {
    Agent: [{ name: 'source'; type: 'string' }, { name: 'connectionId'; type: 'bytes32' }];
  };
  primaryType: 'Agent';
  message: {
    source: 'a' | 'b';
    connectionId: Hex;
  };
}

export interface HyperliquidApproveBuilderFeeTypedData {
  domain: {
    name: 'HyperliquidSignTransaction';
    version: '1';
    chainId: 42161 | 421614;
    verifyingContract: typeof ZERO_ADDRESS;
  };
  types: {
    'HyperliquidTransaction:ApproveBuilderFee': [
      { name: 'hyperliquidChain'; type: 'string' },
      { name: 'maxFeeRate'; type: 'string' },
      { name: 'builder'; type: 'address' },
      { name: 'nonce'; type: 'uint64' },
    ];
  };
  primaryType: 'HyperliquidTransaction:ApproveBuilderFee';
  message: {
    hyperliquidChain: 'Mainnet' | 'Testnet';
    maxFeeRate: string;
    builder: Hex;
    nonce: number;
  };
}

/**
 * Minimal canonical msgpack encoder covering the exact types used in
 * Hyperliquid L1 actions (objects preserving key order, arrays, UTF-8 strings,
 * booleans, null, and safe non-negative integers).
 */
export function encodeMsgpack(value: unknown): Uint8Array {
  const chunks: Uint8Array[] = [];

  function write(val: unknown): void {
    if (val === null || val === undefined) {
      chunks.push(new Uint8Array([0xc0]));
      return;
    }
    if (typeof val === 'boolean') {
      chunks.push(new Uint8Array([val ? 0xc3 : 0xc2]));
      return;
    }
    if (typeof val === 'number') {
      if (!Number.isInteger(val) || val < 0) {
        throw new Error(`Unsupported msgpack number in Hyperliquid action: ${String(val)}`);
      }
      if (val <= 0x7f) {
        chunks.push(new Uint8Array([val]));
      } else if (val <= 0xff) {
        chunks.push(new Uint8Array([0xcc, val]));
      } else if (val <= 0xffff) {
        const buf = new Uint8Array(3);
        buf[0] = 0xcd;
        new DataView(buf.buffer).setUint16(1, val, false);
        chunks.push(buf);
      } else if (val <= 0xffffffff) {
        const buf = new Uint8Array(5);
        buf[0] = 0xce;
        new DataView(buf.buffer).setUint32(1, val, false);
        chunks.push(buf);
      } else {
        const buf = new Uint8Array(9);
        buf[0] = 0xcf;
        new DataView(buf.buffer).setBigUint64(1, BigInt(val), false);
        chunks.push(buf);
      }
      return;
    }
    if (typeof val === 'string') {
      const encoded = new TextEncoder().encode(val);
      const len = encoded.length;
      if (len <= 31) {
        chunks.push(new Uint8Array([0xa0 | len]));
      } else if (len <= 0xff) {
        chunks.push(new Uint8Array([0xd9, len]));
      } else if (len <= 0xffff) {
        const header = new Uint8Array(3);
        header[0] = 0xda;
        new DataView(header.buffer).setUint16(1, len, false);
        chunks.push(header);
      } else {
        const header = new Uint8Array(5);
        header[0] = 0xdb;
        new DataView(header.buffer).setUint32(1, len, false);
        chunks.push(header);
      }
      chunks.push(encoded);
      return;
    }
    if (Array.isArray(val)) {
      const len = val.length;
      if (len <= 15) {
        chunks.push(new Uint8Array([0x90 | len]));
      } else if (len <= 0xffff) {
        const header = new Uint8Array(3);
        header[0] = 0xdc;
        new DataView(header.buffer).setUint16(1, len, false);
        chunks.push(header);
      } else {
        const header = new Uint8Array(5);
        header[0] = 0xdd;
        new DataView(header.buffer).setUint32(1, len, false);
        chunks.push(header);
      }
      for (const item of val) write(item);
      return;
    }
    if (isPlainRecord(val)) {
      const entries = Object.entries(val).filter(([, v]) => v !== undefined);
      const len = entries.length;
      if (len <= 15) {
        chunks.push(new Uint8Array([0x80 | len]));
      } else if (len <= 0xffff) {
        const header = new Uint8Array(3);
        header[0] = 0xde;
        new DataView(header.buffer).setUint16(1, len, false);
        chunks.push(header);
      } else {
        const header = new Uint8Array(5);
        header[0] = 0xdf;
        new DataView(header.buffer).setUint32(1, len, false);
        chunks.push(header);
      }
      for (const [k, v] of entries) {
        write(k);
        write(v);
      }
      return;
    }
    throw new Error(`Unsupported msgpack value type: ${typeof val}`);
  }

  write(value);
  return concatBytes(chunks);
}

/**
 * Compute Hyperliquid's L1 action hash (`connectionId`):
 * `keccak256(msgpack(action) || uint64_be(nonce) || (vaultAddress ? 0x01 || address20 : 0x00))`.
 */
export function computeHyperliquidActionHash(
  action: HyperliquidHashableAction,
  nonce: number,
  vaultAddress?: string
): Hex {
  if (!Number.isSafeInteger(nonce) || nonce < 0) {
    throw new Error('Hyperliquid nonce must be a non-negative integer timestamp in milliseconds');
  }

  const actionBytes = encodeMsgpack(action);
  const nonceBytes = new Uint8Array(8);
  new DataView(nonceBytes.buffer).setBigUint64(0, BigInt(nonce), false);

  if (vaultAddress !== undefined && vaultAddress !== '') {
    const addrBytes = toBytes(
      toLowerAddressHex(vaultAddress, 'Hyperliquid vaultAddress must be a valid 0x EVM address')
    );
    return keccak256(concatBytes([actionBytes, nonceBytes, new Uint8Array([0x01]), addrBytes]));
  }

  return keccak256(concatBytes([actionBytes, nonceBytes, new Uint8Array([0x00])]));
}

export function buildHyperliquidPhantomAgentTypedData(
  action: HyperliquidHashableAction,
  nonce: number,
  options?: { isTestnet?: boolean; vaultAddress?: string }
): HyperliquidAgentTypedData {
  const connectionId = computeHyperliquidActionHash(action, nonce, options?.vaultAddress);
  return {
    domain: {
      name: 'Exchange',
      version: '1',
      chainId: 1337,
      verifyingContract: ZERO_ADDRESS,
    },
    types: {
      Agent: [
        { name: 'source', type: 'string' },
        { name: 'connectionId', type: 'bytes32' },
      ],
    },
    primaryType: 'Agent',
    message: {
      source: options?.isTestnet === true ? 'b' : 'a',
      connectionId,
    },
  };
}

export function buildHyperliquidApproveBuilderFeeTypedData(params: {
  builder: string;
  maxFeeRate: string;
  nonce: number;
  isTestnet?: boolean;
}): HyperliquidApproveBuilderFeeTypedData {
  const builder = params.builder.trim();
  if (!EVM_ADDRESS_RE.test(builder)) {
    throw new Error('Builder address must be a valid 0x EVM address');
  }
  if (!/^\d+(\.\d+)?%$/.test(params.maxFeeRate.trim())) {
    throw new Error('maxFeeRate must be a percentage string such as "0.05%"');
  }
  if (!Number.isInteger(params.nonce) || params.nonce <= 0) {
    throw new Error('nonce must be a positive integer');
  }

  const isTestnet = params.isTestnet === true;
  return {
    domain: {
      name: 'HyperliquidSignTransaction',
      version: '1',
      chainId: isTestnet ? 421614 : 42161,
      verifyingContract: ZERO_ADDRESS,
    },
    types: {
      'HyperliquidTransaction:ApproveBuilderFee': [
        { name: 'hyperliquidChain', type: 'string' },
        { name: 'maxFeeRate', type: 'string' },
        { name: 'builder', type: 'address' },
        { name: 'nonce', type: 'uint64' },
      ],
    },
    primaryType: 'HyperliquidTransaction:ApproveBuilderFee',
    message: {
      hyperliquidChain: isTestnet ? 'Testnet' : 'Mainnet',
      maxFeeRate: params.maxFeeRate.trim(),
      builder: toLowerAddressHex(builder, 'Builder address must be a valid 0x EVM address'),
      nonce: params.nonce,
    },
  };
}

/**
 * Split a 65-byte ECDSA hex signature (`0x` + 130 hex chars) into Hyperliquid's
 * `{ r, s, v }` object, normalising `v` of `0`/`1` to `27`/`28`.
 */
export function splitEvmSignature(signatureHex: string): HyperliquidSplitSignature {
  const trimmed = signatureHex.trim();
  if (!SIGNATURE_HEX_RE.test(trimmed) || !isHex(trimmed)) {
    throw new Error('Expected a 65-byte 0x-prefixed ECDSA signature');
  }
  const bytes = toBytes(trimmed);
  const r = bytesToHex(bytes.slice(0, 32));
  const s = bytesToHex(bytes.slice(32, 64));
  const rawV = bytes[64];
  const v = rawV === 0 || rawV === 27 ? 27 : rawV === 1 || rawV === 28 ? 28 : null;
  if (v === null) {
    throw new Error(`Invalid ECDSA recovery byte v=${String(rawV)}`);
  }
  return { r, s, v };
}

const ExchangeResponseSchema = z.object({
  status: z.enum(['ok', 'err']),
  response: z.unknown(),
});

export interface HyperliquidExchangeResult {
  status: 'ok' | 'err';
  response: unknown;
}

const ActionErrorsSchema = z.object({
  data: z.object({ statuses: z.array(z.unknown()) }),
});
const ActionErrorSchema = z.object({ error: z.string() });

/**
 * Hyperliquid answers `status: 'ok'` for any request it could read, and reports
 * a refused order or cancel inside `response.data.statuses`. Surface that as an
 * error, so a refused order is never reported as accepted.
 */
function withActionErrors(result: HyperliquidExchangeResult): HyperliquidExchangeResult {
  const parsed = ActionErrorsSchema.safeParse(result.response);
  if (result.status === 'err' || !parsed.success) return result;
  const refused = parsed.data.data.statuses.some((s) => ActionErrorSchema.safeParse(s).success);
  return refused ? { status: 'err', response: result.response } : result;
}

export async function submitHyperliquidExchangeAction(params: {
  action: HyperliquidL1Action;
  nonce: number;
  signatureHex: string;
  isTestnet?: boolean;
  vaultAddress?: string;
}): Promise<HyperliquidExchangeResult> {
  if (!Number.isSafeInteger(params.nonce) || params.nonce <= 0) {
    throw new Error('Hyperliquid nonce must be a positive integer timestamp in milliseconds');
  }
  const signature = splitEvmSignature(params.signatureHex);
  const endpoint =
    params.isTestnet === true ? HYPERLIQUID_TESTNET_EXCHANGE_URL : HYPERLIQUID_EXCHANGE_URL;

  const body: Record<string, unknown> = {
    action: params.action,
    nonce: params.nonce,
    signature,
  };
  if (params.vaultAddress !== undefined && params.vaultAddress.trim() !== '') {
    body.vaultAddress = params.vaultAddress.trim().toLowerCase();
  }

  const res = await safeFetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  return withActionErrors(
    parseOrThrow(ExchangeResponseSchema, await res.json(), 'hyperliquid.exchange(ingress)')
  );
}

/**
 * Submit a user-signed `approveBuilderFee` action to Hyperliquid's `/exchange`
 * endpoint using the signature produced over
 * `buildHyperliquidApproveBuilderFeeTypedData`.
 */
export async function submitHyperliquidApproveBuilderFee(params: {
  builder: string;
  maxFeeRate: string;
  nonce: number;
  signatureHex: string;
  isTestnet?: boolean;
}): Promise<HyperliquidExchangeResult> {
  const builder = params.builder.trim();
  if (!EVM_ADDRESS_RE.test(builder)) {
    throw new Error('Builder address must be a valid 0x EVM address');
  }
  const signature = splitEvmSignature(params.signatureHex);
  const isTestnet = params.isTestnet === true;
  const endpoint = isTestnet ? HYPERLIQUID_TESTNET_EXCHANGE_URL : HYPERLIQUID_EXCHANGE_URL;

  const body = {
    action: {
      type: 'approveBuilderFee',
      hyperliquidChain: isTestnet ? 'Testnet' : 'Mainnet',
      signatureChainId: isTestnet ? '0x66eee' : '0xa4b1',
      maxFeeRate: params.maxFeeRate.trim(),
      builder: builder.toLowerCase(),
      nonce: params.nonce,
    },
    nonce: params.nonce,
    signature,
  };

  const res = await safeFetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  return parseOrThrow(ExchangeResponseSchema, await res.json(), 'hyperliquid.exchange(ingress)');
}
