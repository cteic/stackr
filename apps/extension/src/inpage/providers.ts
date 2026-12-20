/**
 * Pure, testable multi-chain dApp provider builders for the Stackr extension.
 *
 * Implements:
 * - EIP-1193 + EIP-6963 Ethereum provider discovery
 * - Leather-compatible BTC + STX JSON-RPC 2.0 provider
 * - Phantom-compatible Solana provider
 * - Non-destructive window namespace installation
 */

import {
  ProviderRpcError,
  RPC_ERROR_CODES,
  rpcErrorCodeOf,
  type RpcErrorCode,
} from '../rpc-errors.js';
import type { GrantEvents } from './bridge.js';

export type RpcTransport = (method: string, params?: unknown) => Promise<unknown>;

export type EventListener = (...args: unknown[]) => void;

export const STACKR_WALLET_NAME = 'Stackr Wallet';
export const STACKR_RDNS = 'ie.stackr.wallet';
export const STACKR_ICON_DATA_URI =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiBmaWxsPSIjMDAwMDAwIi8+PHJlY3QgeD0iMTAiIHk9IjMwIiB3aWR0aD0iOCIgaGVpZ2h0PSIyMiIgZmlsbD0iIzg0OWVmZiIvPjxyZWN0IHg9IjIyIiB5PSIyMCIgd2lkdGg9IjgiIGhlaWdodD0iMzIiIGZpbGw9IiNmNzkzMWEiLz48cmVjdCB4PSIzNCIgeT0iMTIiIHdpZHRoPSI4IiBoZWlnaHQ9IjQwIiBmaWxsPSIjN2Y4MGZmIi8+PHJlY3QgeD0iNDYiIHk9IjI0IiB3aWR0aD0iOCIgaGVpZ2h0PSIyOCIgZmlsbD0iI2I5N2NmZiIvPjwvc3ZnPg==';

const FALLBACK_EIP6963_UUID = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_LOOKUP = new Map<string, number>();
for (let i = 0; i < BASE58_ALPHABET.length; i += 1) {
  const ch = BASE58_ALPHABET[i];
  if (ch !== undefined) {
    BASE58_LOOKUP.set(ch, i);
  }
}

export interface EthereumRequestArgs {
  method: string;
  params?: unknown[];
}

export interface EthereumProvider {
  readonly isStackr: true;
  request(args: EthereumRequestArgs): Promise<unknown>;
  on(event: string, listener: EventListener): void;
  removeListener(event: string, listener: EventListener): void;
}

export interface Eip6963ProviderInfo {
  readonly uuid: string;
  readonly name: string;
  readonly icon: string;
  readonly rdns: string;
}

export interface Eip6963ProviderDetail {
  readonly info: Eip6963ProviderInfo;
  readonly provider: EthereumProvider;
}

export interface Eip6963EventTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
  dispatchEvent(event: Event): boolean;
}

export interface Eip6963AnnouncementHandle {
  readonly detail: Eip6963ProviderDetail;
  announce(): void;
  dispose(): void;
}

export interface LeatherRequestPayload {
  method: string;
  params?: unknown;
}

export interface LeatherJsonRpcResponse<T = unknown> {
  jsonrpc: '2.0';
  id: string;
  result: T;
}

export interface LeatherJsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: string;
  error: { code: RpcErrorCode; message: string };
}

export interface LeatherProvider {
  readonly isStackr: true;
  request(
    methodOrPayload: string | LeatherRequestPayload,
    params?: unknown
  ): Promise<LeatherJsonRpcResponse>;
}

export interface SolanaPublicKey {
  toBase58(): string;
  toString(): string;
  toBytes(): Uint8Array;
  toJSON(): string;
  equals(other: { toBase58(): string } | string | null | undefined): boolean;
}

export interface SolanaConnectOptions {
  onlyIfTrusted?: boolean;
}

export interface SolanaTransactionLike {
  serializeMessage?(): Uint8Array;
  message?: {
    serialize(): Uint8Array;
    staticAccountKeys?: ReadonlyArray<SolanaPublicKey>;
    header?: {
      numRequiredSignatures?: number;
    };
  };
  signatures?: ReadonlyArray<Uint8Array | { publicKey?: SolanaPublicKey }>;
  addSignature?(publicKey: SolanaPublicKey, signature: Uint8Array): void;
}

export interface SolanaSignMessageResult {
  signature: Uint8Array;
  publicKey: SolanaPublicKey;
}

export interface SolanaSignTransactionResult {
  signature: Uint8Array;
  signatureBase58: string;
  publicKey: SolanaPublicKey;
}

export type SolanaProviderEvent = 'connect' | 'disconnect' | 'accountChanged';

export interface SolanaProvider {
  readonly isPhantom: false;
  readonly isStackr: true;
  readonly publicKey: SolanaPublicKey | null;
  readonly isConnected: boolean;
  connect(opts?: SolanaConnectOptions): Promise<{ publicKey: SolanaPublicKey }>;
  disconnect(): Promise<void>;
  signMessage(message: Uint8Array | string): Promise<SolanaSignMessageResult>;
  signTransaction(
    serializedTx: Uint8Array | string | SolanaTransactionLike
  ): Promise<SolanaSignTransactionResult | SolanaTransactionLike>;
  on(event: SolanaProviderEvent, listener: EventListener): void;
  off(event: SolanaProviderEvent, listener: EventListener): void;
  removeListener(event: SolanaProviderEvent, listener: EventListener): void;
}

export interface StackrRpcProvider {
  readonly isStackr: true;
  request(method: string, params?: unknown): Promise<unknown>;
}

export interface StackrSolanaProvider {
  readonly isStackr: true;
  getAddress(): Promise<unknown>;
  signMessage(message: string): Promise<unknown>;
}

export interface SuiProvider {
  readonly isStackr: true;
  getAddress(): Promise<unknown>;
  signMessage(message: string): Promise<unknown>;
}

export interface StackrNamespace {
  ethereum: EthereumProvider;
  leather: LeatherProvider;
  btc: StackrRpcProvider;
  stacks: StackrRpcProvider;
  solana: StackrSolanaProvider;
  sui: SuiProvider;
}

export interface WindowProviderHost {
  stackr?: StackrNamespace;
  ethereum?: unknown;
  LeatherProvider?: unknown;
  phantom?: unknown;
  btc?: unknown;
  StacksProvider?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function decodeBase58(input: string): Uint8Array {
  if (input.length === 0) {
    return new Uint8Array(0);
  }
  let leadingZeros = 0;
  while (leadingZeros < input.length && input[leadingZeros] === '1') {
    leadingZeros += 1;
  }
  const digits: number[] = [0];
  for (let i = leadingZeros; i < input.length; i += 1) {
    const ch = input[i];
    const value = ch === undefined ? undefined : BASE58_LOOKUP.get(ch);
    if (value === undefined) {
      throw new Error('Invalid base58 character');
    }
    let carry = value;
    for (let j = 0; j < digits.length; j += 1) {
      const current = digits[j] ?? 0;
      carry += current * 58;
      digits[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      digits.push(carry & 0xff);
      carry >>= 8;
    }
  }
  while (digits.length > 0 && digits[digits.length - 1] === 0) {
    digits.pop();
  }
  const out = new Uint8Array(leadingZeros + digits.length);
  for (let i = 0; i < digits.length; i += 1) {
    out[leadingZeros + i] = digits[digits.length - 1 - i] ?? 0;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

export function hexToBytes(hex: string): Uint8Array {
  const normalized = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (
    normalized.length === 0 ||
    normalized.length % 2 !== 0 ||
    !/^[0-9a-fA-F]+$/.test(normalized)
  ) {
    throw new Error('Invalid hex byte string');
  }
  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function createSolanaPublicKey(address: string, publicKeyHex?: string): SolanaPublicKey {
  const keyBytes =
    typeof publicKeyHex === 'string' && publicKeyHex.length > 0
      ? hexToBytes(publicKeyHex)
      : decodeBase58(address);

  return {
    toBase58(): string {
      return address;
    },
    toString(): string {
      return address;
    },
    toJSON(): string {
      return address;
    },
    toBytes(): Uint8Array {
      return new Uint8Array(keyBytes);
    },
    equals(other: { toBase58(): string } | string | null | undefined): boolean {
      if (other === null || other === undefined) {
        return false;
      }
      if (typeof other === 'string') {
        return other === address;
      }
      return other.toBase58() === address;
    },
  };
}

function createEventBus(): {
  emit(event: string, ...args: unknown[]): void;
  on(event: string, listener: EventListener): void;
  off(event: string, listener: EventListener): void;
} {
  const listeners = new Map<string, Set<EventListener>>();

  return {
    emit(event: string, ...args: unknown[]): void {
      const set = listeners.get(event);
      if (set === undefined) return;
      for (const listener of set) {
        try {
          listener(...args);
        } catch {
          // One dApp listener failing must not break other listeners.
        }
      }
    },
    on(event: string, listener: EventListener): void {
      let set = listeners.get(event);
      if (set === undefined) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
    },
    off(event: string, listener: EventListener): void {
      listeners.get(event)?.delete(listener);
    },
  };
}

export function createEthereumProvider(
  callBackground: RpcTransport,
  events?: GrantEvents
): EthereumProvider {
  const bus = createEventBus();
  let lastEmittedAccountsKey = '';

  function notifyAccountsIfChanged(accounts: unknown): void {
    if (!Array.isArray(accounts)) return;
    const normalized = accounts.filter((item): item is string => typeof item === 'string');
    const key = normalized.map((addr) => addr.toLowerCase()).join(',');
    if (key === lastEmittedAccountsKey) return;
    lastEmittedAccountsKey = key;
    bus.emit('accountsChanged', normalized);
  }

  events?.onGrantsRemoved((chains) => {
    if (chains.includes('eth')) notifyAccountsIfChanged([]);
  });
  events?.onLocked(() => notifyAccountsIfChanged([]));

  return {
    isStackr: true,
    async request(args: EthereumRequestArgs): Promise<unknown> {
      const result = await callBackground(args.method, args.params);
      if (args.method === 'eth_requestAccounts' || args.method === 'eth_accounts') {
        notifyAccountsIfChanged(result);
      }
      return result;
    },
    on(event: string, listener: EventListener): void {
      bus.on(event, listener);
    },
    removeListener(event: string, listener: EventListener): void {
      bus.off(event, listener);
    },
  };
}

function generateProviderUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return FALLBACK_EIP6963_UUID;
}

export function announceEip6963Provider(
  target: Eip6963EventTarget,
  provider: EthereumProvider,
  options?: { uuid?: string }
): Eip6963AnnouncementHandle {
  const uuid = options?.uuid ?? generateProviderUuid();
  const detail: Eip6963ProviderDetail = Object.freeze({
    info: Object.freeze({
      uuid,
      name: STACKR_WALLET_NAME,
      icon: STACKR_ICON_DATA_URI,
      rdns: STACKR_RDNS,
    }),
    provider,
  });

  function announce(): void {
    target.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
  }

  target.addEventListener('eip6963:requestProvider', announce);
  announce();

  return {
    detail,
    announce,
    dispose(): void {
      target.removeEventListener('eip6963:requestProvider', announce);
    },
  };
}

const LEATHER_RPC_METHOD_MAP: ReadonlyMap<string, string> = new Map<string, string>([
  ['getAddresses', 'leather_getAddresses'],
  ['signMessage', 'leather_signMessage'],
  ['signPsbt', 'leather_signPsbt'],
  ['stx_getAddresses', 'stx_getAddresses'],
  ['stx_signMessage', 'stx_signMessage'],
  ['stx_signTransaction', 'stx_signTransaction'],
  ['btc_getAddresses', 'btc_getAddresses'],
  ['btc_signMessage', 'btc_signMessage'],
]);

/** Leather rejects with a JSON-RPC 2.0 error response, not an `Error`. */
function leatherError(id: string, err: unknown): LeatherJsonRpcErrorResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: rpcErrorCodeOf(err),
      message: err instanceof Error ? err.message : 'Stackr Wallet request failed',
    },
  };
}

export function createLeatherProvider(
  callBackground: RpcTransport,
  makeId?: () => string
): LeatherProvider {
  let seq = 0;
  const nextId =
    makeId ??
    (() => {
      seq += 1;
      return `stackr-leather-${seq}`;
    });

  return {
    isStackr: true,
    async request(
      methodOrPayload: string | LeatherRequestPayload,
      params?: unknown
    ): Promise<LeatherJsonRpcResponse> {
      const method = typeof methodOrPayload === 'string' ? methodOrPayload : methodOrPayload.method;
      const resolvedParams = typeof methodOrPayload === 'string' ? params : methodOrPayload.params;
      const id = nextId();
      const rpcMethod = LEATHER_RPC_METHOD_MAP.get(method);
      if (rpcMethod === undefined) {
        throw leatherError(
          id,
          new ProviderRpcError(
            RPC_ERROR_CODES.unsupportedMethod,
            `Unsupported Leather RPC method: ${method}`
          )
        );
      }
      try {
        const result = await callBackground(rpcMethod, resolvedParams);
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        throw leatherError(id, err);
      }
    },
  };
}

function decodeSolanaMessageInput(message: Uint8Array | string): string {
  if (typeof message === 'string') {
    return message;
  }
  if (message instanceof Uint8Array) {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(message);
    } catch {
      throw new Error('Stackr Wallet can only sign readable UTF-8 text messages');
    }
  }
  throw new Error('signMessage expects a Uint8Array or string');
}

function isSolanaPublicKey(value: unknown): value is SolanaPublicKey {
  return (
    isRecord(value) &&
    typeof value.toBase58 === 'function' &&
    typeof value.toString === 'function' &&
    typeof value.toBytes === 'function' &&
    typeof value.toJSON === 'function' &&
    typeof value.equals === 'function'
  );
}

function resolveTransactionSignerKey(
  txObject: SolanaTransactionLike,
  fallbackKey: SolanaPublicKey
): SolanaPublicKey {
  const signerAddress = fallbackKey.toBase58();

  const staticKeys = txObject.message?.staticAccountKeys;
  if (Array.isArray(staticKeys)) {
    const requiredCount = txObject.message?.header?.numRequiredSignatures;
    const signerKeys =
      typeof requiredCount === 'number' && requiredCount >= 0
        ? staticKeys.slice(0, requiredCount)
        : staticKeys;
    const matched = signerKeys.find(
      (candidate) => isSolanaPublicKey(candidate) && candidate.toBase58() === signerAddress
    );
    if (matched !== undefined) {
      return matched;
    }
    throw new Error(`Signer ${signerAddress} is not required to sign this transaction`);
  }

  if (Array.isArray(txObject.signatures)) {
    for (const entry of txObject.signatures) {
      if (
        !(entry instanceof Uint8Array) &&
        isRecord(entry) &&
        isSolanaPublicKey(entry.publicKey) &&
        entry.publicKey.toBase58() === signerAddress
      ) {
        return entry.publicKey;
      }
    }
  }

  return fallbackKey;
}

function extractSolanaTransactionBase64(
  serializedTx: Uint8Array | string | SolanaTransactionLike
): { messageBase64: string; txObject: SolanaTransactionLike | null } {
  if (serializedTx instanceof Uint8Array) {
    return { messageBase64: bytesToBase64(serializedTx), txObject: null };
  }
  if (typeof serializedTx === 'string') {
    if (serializedTx.trim().length === 0) {
      throw new Error('signTransaction requires non-empty serialized transaction data');
    }
    return { messageBase64: serializedTx, txObject: null };
  }
  if (isRecord(serializedTx)) {
    const txLike: SolanaTransactionLike = serializedTx;
    if (typeof txLike.serializeMessage === 'function') {
      const bytes = txLike.serializeMessage();
      if (bytes instanceof Uint8Array) {
        return { messageBase64: bytesToBase64(bytes), txObject: txLike };
      }
    }
    if (txLike.message !== undefined && typeof txLike.message.serialize === 'function') {
      const bytes = txLike.message.serialize();
      if (bytes instanceof Uint8Array) {
        return { messageBase64: bytesToBase64(bytes), txObject: txLike };
      }
    }
  }
  throw new Error(
    'signTransaction requires serialized transaction bytes, base64 string, or a Transaction object'
  );
}

export function createSolanaProvider(
  callBackground: RpcTransport,
  events?: GrantEvents
): SolanaProvider {
  const bus = createEventBus();
  let currentPublicKey: SolanaPublicKey | null = null;
  let connected = false;
  let connectGeneration = 0;

  // The wallet removed this site's Solana grant: stop claiming to be connected.
  events?.onGrantsRemoved((chains) => {
    if (!chains.includes('sol') || !connected) return;
    connectGeneration += 1;
    currentPublicKey = null;
    connected = false;
    bus.emit('disconnect');
  });

  function resolveSignerPublicKey(response: Record<string, unknown>): SolanaPublicKey {
    const address = typeof response.address === 'string' ? response.address : '';
    const publicKeyHex = typeof response.publicKey === 'string' ? response.publicKey : undefined;
    if (address.length > 0) {
      return createSolanaPublicKey(address, publicKeyHex);
    }
    if (currentPublicKey !== null) {
      return currentPublicKey;
    }
    throw new Error('Wallet did not return a Solana public key');
  }

  return {
    isPhantom: false,
    isStackr: true,
    get publicKey(): SolanaPublicKey | null {
      return currentPublicKey;
    },
    get isConnected(): boolean {
      return connected;
    },
    async connect(opts?: SolanaConnectOptions): Promise<{ publicKey: SolanaPublicKey }> {
      const generation = connectGeneration;
      const rpcParams = opts?.onlyIfTrusted === true ? { onlyIfTrusted: true } : undefined;
      const raw = await callBackground('sol_connect', rpcParams);
      if (generation !== connectGeneration) {
        throw new Error('Solana connection cancelled by disconnect');
      }
      if (!isRecord(raw) || typeof raw.address !== 'string' || raw.address.length === 0) {
        throw new Error('Stackr Wallet did not return a valid Solana address');
      }
      const publicKeyHex = typeof raw.publicKey === 'string' ? raw.publicKey : undefined;
      const nextKey = createSolanaPublicKey(raw.address, publicKeyHex);
      const previousKey = currentPublicKey;
      currentPublicKey = nextKey;
      connected = true;
      if (previousKey !== null && !previousKey.equals(nextKey)) {
        bus.emit('accountChanged', nextKey);
      }
      bus.emit('connect', nextKey);
      return { publicKey: nextKey };
    },
    async disconnect(): Promise<void> {
      connectGeneration += 1;
      currentPublicKey = null;
      connected = false;
      bus.emit('disconnect');
    },
    async signMessage(message: Uint8Array | string): Promise<SolanaSignMessageResult> {
      const decoded = decodeSolanaMessageInput(message);
      const raw = await callBackground('sol_signMessage', { message: decoded });
      if (!isRecord(raw) || typeof raw.signature !== 'string' || raw.signature.length === 0) {
        throw new Error('Stackr Wallet did not return a valid Solana signature');
      }
      const signature = decodeBase58(raw.signature);
      const publicKey = resolveSignerPublicKey(raw);
      return { signature, publicKey };
    },
    async signTransaction(
      serializedTx: Uint8Array | string | SolanaTransactionLike
    ): Promise<SolanaSignTransactionResult | SolanaTransactionLike> {
      const { messageBase64, txObject } = extractSolanaTransactionBase64(serializedTx);
      const raw = await callBackground('sol_signTransaction', { messageBase64 });
      if (!isRecord(raw) || typeof raw.signature !== 'string' || raw.signature.length === 0) {
        throw new Error('Stackr Wallet did not return a valid Solana transaction signature');
      }
      const signature = decodeBase58(raw.signature);
      const publicKey = resolveSignerPublicKey(raw);
      if (txObject !== null && typeof txObject.addSignature === 'function') {
        const signerKey = resolveTransactionSignerKey(txObject, publicKey);
        txObject.addSignature(signerKey, signature);
        return txObject;
      }
      return {
        signature,
        signatureBase58: raw.signature,
        publicKey,
      };
    },
    on(event: SolanaProviderEvent, listener: EventListener): void {
      bus.on(event, listener);
    },
    off(event: SolanaProviderEvent, listener: EventListener): void {
      bus.off(event, listener);
    },
    removeListener(event: SolanaProviderEvent, listener: EventListener): void {
      bus.off(event, listener);
    },
  };
}

export function createStackrRpcProvider(callBackground: RpcTransport): StackrRpcProvider {
  return {
    isStackr: true,
    request(method: string, params?: unknown): Promise<unknown> {
      return callBackground(method, params);
    },
  };
}

export function createStackrSolanaProvider(callBackground: RpcTransport): StackrSolanaProvider {
  return {
    isStackr: true,
    getAddress(): Promise<unknown> {
      return callBackground('sol_getAddress');
    },
    signMessage(message: string): Promise<unknown> {
      return callBackground('sol_signMessage', { message });
    },
  };
}

export function createSuiProvider(callBackground: RpcTransport): SuiProvider {
  return {
    isStackr: true,
    getAddress(): Promise<unknown> {
      return callBackground('sui_getAddress');
    },
    signMessage(message: string): Promise<unknown> {
      return callBackground('sui_signMessage', { message });
    },
  };
}

export function installWindowProviders(
  target: WindowProviderHost,
  providers: {
    ethereum: EthereumProvider;
    leather: LeatherProvider;
    btc: StackrRpcProvider;
    stacks: StackrRpcProvider;
    solana: StackrSolanaProvider;
    phantomSolana: SolanaProvider;
    sui: SuiProvider;
  }
): void {
  target.stackr = {
    ethereum: providers.ethereum,
    leather: providers.leather,
    btc: providers.btc,
    stacks: providers.stacks,
    solana: providers.solana,
    sui: providers.sui,
  };

  // Expose standard globals non-destructively only when unclaimed by another wallet.
  try {
    if (target.ethereum === undefined) {
      target.ethereum = providers.ethereum;
    }
  } catch {
    // Another wallet locked window.ethereum.
  }

  try {
    if (target.LeatherProvider === undefined) {
      target.LeatherProvider = providers.leather;
    }
  } catch {
    // Another wallet locked window.LeatherProvider.
  }

  try {
    if (target.phantom === undefined) {
      target.phantom = { solana: providers.phantomSolana };
    } else if (isRecord(target.phantom) && target.phantom.solana === undefined) {
      target.phantom.solana = providers.phantomSolana;
    }
  } catch {
    // Another wallet locked window.phantom.
  }

  try {
    if (target.btc === undefined) {
      target.btc = providers.leather;
    }
  } catch {
    // Another wallet locked window.btc.
  }

  try {
    if (target.StacksProvider === undefined) {
      target.StacksProvider = providers.leather;
    }
  } catch {
    // Another wallet locked window.StacksProvider.
  }
}
