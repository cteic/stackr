import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import {
  ALREADY_KNOWN_PATTERN,
  getForBroadcastCheck,
  isUncertainHttpStatus,
  postForBroadcast,
  toRebroadcastOutcome,
  unwrapBroadcastOutcome,
  type BroadcastOutcome,
  type RebroadcastOutcome,
} from './broadcast-outcome.js';
import { tryBtcTxidFromRawHex } from './btc-txid.js';
import { parseOrThrow } from './validate.js';

const BLOCKSTREAM_API = 'https://blockstream.info/api';

const HEX_TXID_REGEX = /^[0-9a-fA-F]{64}$/;
const EVEN_HEX_REGEX = /^(?:[0-9a-fA-F]{2})+$/;

/** Minimum economical Taproot/standard change output in satoshis. */
export const BTC_DUST_THRESHOLD_SATS = 546n;

/**
 * Coins this small are never spent, because they may carry an Ordinal or Rune
 * and spending one as plain Bitcoin gives the asset away. This is a size rule
 * only: it cannot see an asset sitting on a larger coin.
 */
export const BTC_HELD_BACK_MAX_SATS = 10_000n;

export interface BtcUtxo {
  txid: string;
  vout: number;
  valueSats: bigint;
  confirmed: boolean;
}

export interface BtcFeeRates {
  fast: number;
  medium: number;
  slow: number;
}

export interface SelectBtcUtxosParams {
  utxos: readonly BtcUtxo[];
  amountSats: bigint;
  feeRateSatPerVbyte: number;
}

export interface BtcUtxoSelection {
  inputs: BtcUtxo[];
  totalInputSats: bigint;
  feeSats: bigint;
  changeSats: bigint;
}

const BlockstreamUtxoSchema = z.object({
  txid: z.string().regex(HEX_TXID_REGEX, 'expected 64-character hex txid'),
  vout: z.number().int().nonnegative(),
  value: z.number().int().nonnegative(),
  status: z.object({
    confirmed: z.boolean(),
  }),
});

const BlockstreamUtxoListSchema = z.array(BlockstreamUtxoSchema);

const BlockstreamFeeEstimatesSchema = z.record(z.string(), z.number().finite().nonnegative());

const BtcBroadcastTxidSchema = z.string().regex(HEX_TXID_REGEX, 'expected 64-character hex txid');

const DEFAULT_FEE_RATES: BtcFeeRates = {
  fast: 10,
  medium: 5,
  slow: 2,
};

function pickFeeRate(
  estimates: Record<string, number>,
  preferredKeys: readonly string[],
  fallback: number
): number {
  for (const key of preferredKeys) {
    const value = estimates[key];
    if (value !== undefined) {
      return Math.max(1, Math.ceil(value));
    }
  }
  return Math.max(1, Math.ceil(fallback));
}

export async function fetchBtcUtxos(address: string): Promise<BtcUtxo[]> {
  assertValidAddress('btc', address);
  const res = await fetch(`${BLOCKSTREAM_API}/address/${encodeURIComponent(address)}/utxo`);

  if (!res.ok) {
    throw new Error(`Failed to fetch BTC UTXOs: ${res.status} ${res.statusText}`);
  }

  const data = parseOrThrow(BlockstreamUtxoListSchema, await res.json(), 'btc.fetchUtxos(ingress)');

  return data.map((utxo) => ({
    txid: utxo.txid.toLowerCase(),
    vout: utxo.vout,
    valueSats: BigInt(utxo.value),
    confirmed: utxo.status.confirmed,
  }));
}

export async function fetchBtcFeeRates(): Promise<BtcFeeRates> {
  const res = await fetch(`${BLOCKSTREAM_API}/fee-estimates`);

  if (!res.ok) {
    throw new Error(`Failed to fetch BTC fee rates: ${res.status} ${res.statusText}`);
  }

  const data = parseOrThrow(
    BlockstreamFeeEstimatesSchema,
    await res.json(),
    'btc.fetchFeeRates(ingress)'
  );

  return {
    fast: pickFeeRate(data, ['2', '1', '3', '6'], DEFAULT_FEE_RATES.fast),
    medium: pickFeeRate(data, ['6', '3', '10', '2'], DEFAULT_FEE_RATES.medium),
    slow: pickFeeRate(data, ['24', '144', '12', '6'], DEFAULT_FEE_RATES.slow),
  };
}

/**
 * Estimate virtual size (vbytes) for a BIP-86 P2TR key-path transaction.
 */
export function estimateTaprootVbytes(inputCount: number, outputCount: number): number {
  return Math.ceil(10.5 + inputCount * 57.5 + outputCount * 43);
}

function formatSats(sats: bigint): string {
  return sats.toString().replace(/\B(?=(\d{3})+$)/g, ',');
}

function estimateFeeSats(
  inputCount: number,
  outputCount: number,
  feeRateSatPerVbyte: number
): bigint {
  const vbytes = estimateTaprootVbytes(inputCount, outputCount);
  return BigInt(Math.ceil(vbytes * feeRateSatPerVbyte));
}

/**
 * Select UTXOs for a BTC send: prefers confirmed UTXOs first, then largest-first
 * greedy selection. Computes fee for 2 outputs (recipient + change), drops dust
 * change (< 546 sats) into the fee, and supports 1-output max spends when no
 * change output is produced. Coins of BTC_HELD_BACK_MAX_SATS or less are left out.
 */
export function selectBtcUtxos(params: SelectBtcUtxosParams): BtcUtxoSelection {
  const { utxos, amountSats, feeRateSatPerVbyte } = params;

  if (amountSats <= 0n) {
    throw new Error('BTC send amount must be positive');
  }
  if (!Number.isFinite(feeRateSatPerVbyte) || feeRateSatPerVbyte <= 0) {
    throw new Error('BTC fee rate must be a positive number');
  }

  const heldBackSats = utxos
    .filter((utxo) => utxo.valueSats <= BTC_HELD_BACK_MAX_SATS)
    .reduce((total, utxo) => total + utxo.valueSats, 0n);

  const ordered = utxos
    .filter((utxo) => utxo.valueSats > BTC_HELD_BACK_MAX_SATS)
    .sort((a, b) => {
      if (a.confirmed !== b.confirmed) {
        return a.confirmed ? -1 : 1;
      }
      if (b.valueSats > a.valueSats) return 1;
      if (b.valueSats < a.valueSats) return -1;
      return 0;
    });

  const selected: BtcUtxo[] = [];
  let totalInputSats = 0n;

  for (const utxo of ordered) {
    selected.push(utxo);
    totalInputSats += utxo.valueSats;

    const feeWithChange = estimateFeeSats(selected.length, 2, feeRateSatPerVbyte);
    if (totalInputSats >= amountSats + feeWithChange) {
      const rawChange = totalInputSats - amountSats - feeWithChange;
      if (rawChange >= BTC_DUST_THRESHOLD_SATS) {
        return {
          inputs: selected,
          totalInputSats,
          feeSats: feeWithChange,
          changeSats: rawChange,
        };
      }
      // Drop dust change into the miner fee cleanly (1 output, fee >= 2-output fee).
      return {
        inputs: selected,
        totalInputSats,
        feeSats: totalInputSats - amountSats,
        changeSats: 0n,
      };
    }

    const feeWithoutChange = estimateFeeSats(selected.length, 1, feeRateSatPerVbyte);
    if (totalInputSats >= amountSats + feeWithoutChange) {
      return {
        inputs: selected,
        totalInputSats,
        feeSats: totalInputSats - amountSats,
        changeSats: 0n,
      };
    }
  }

  if (heldBackSats > 0n) {
    throw new Error(
      `Insufficient BTC balance. ${formatSats(heldBackSats)} sats are held back in small coins that may carry Ordinals or Runes.`
    );
  }
  throw new Error('Insufficient BTC balance');
}

/**
 * Broadcast a signed BTC transaction and say what happened. Never throws for a
 * node or network failure: see `BroadcastOutcome`. The signed hex comes back
 * on an uncertain result so the same bytes can be sent again.
 */
export async function broadcastBtcTxOutcome(rawTxHex: string): Promise<BroadcastOutcome<string>> {
  const normalizedHex = rawTxHex.trim();
  if (!EVEN_HEX_REGEX.test(normalizedHex)) {
    throw new Error('Invalid raw BTC transaction hex');
  }

  const res = await postForBroadcast(`${BLOCKSTREAM_API}/tx`, {
    headers: { 'content-type': 'text/plain' },
    body: normalizedHex,
  });
  if (res.kind === 'network') {
    return { status: 'uncertain', reason: `BTC broadcast: ${res.reason}`, signed: normalizedHex };
  }

  const detail = res.text.trim();
  if (!res.ok) {
    const reason = `Failed to broadcast BTC transaction: ${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`;
    if (ALREADY_KNOWN_PATTERN.test(detail)) {
      const txid = tryBtcTxidFromRawHex(normalizedHex);
      if (txid !== undefined) return { status: 'accepted', txid };
      return { status: 'uncertain', reason, signed: normalizedHex };
    }
    if (isUncertainHttpStatus(res.status)) {
      return { status: 'uncertain', reason, signed: normalizedHex };
    }
    return { status: 'rejected', reason, httpStatus: res.status };
  }

  const parsed = BtcBroadcastTxidSchema.safeParse(detail);
  if (!parsed.success) {
    return {
      status: 'uncertain',
      reason: `btc.broadcastTx(ingress) failed validation: ${parsed.error.message}`,
      signed: normalizedHex,
    };
  }
  return { status: 'accepted', txid: parsed.data.toLowerCase() };
}

/**
 * Send the same signed BTC transaction again after an uncertain result. A
 * refusal is never final here: if the node refuses, the txid is looked up, and
 * a transaction the indexer knows counts as accepted. Anything else is
 * uncertain, so the app never signs a second payment.
 */
export async function rebroadcastBtcTxOutcome(
  rawTxHex: string
): Promise<RebroadcastOutcome<string>> {
  const outcome = await broadcastBtcTxOutcome(rawTxHex);
  if (outcome.status !== 'rejected') return outcome;
  const normalizedHex = rawTxHex.trim();
  const txid = tryBtcTxidFromRawHex(normalizedHex);
  if (txid !== undefined) {
    const status = await getForBroadcastCheck(`${BLOCKSTREAM_API}/tx/${txid}/status`);
    if (status.kind === 'response' && status.ok) return { status: 'accepted', txid };
  }
  return toRebroadcastOutcome(outcome, normalizedHex);
}

export async function broadcastBtcTx(rawTxHex: string): Promise<{ txid: string }> {
  return unwrapBroadcastOutcome(await broadcastBtcTxOutcome(rawTxHex));
}
