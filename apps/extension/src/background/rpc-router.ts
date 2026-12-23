import { unconfiguredUtxoAssetIndexer, type BtcUtxoAssetIndexer } from '@stackr/services';
import {
  describeBtcPsbt,
  describeEthTypedData,
  describeSolTransaction,
  describeStxTransaction,
  EthTypedDataPayloadSchema,
  listBtcPsbtOwnInputs,
  SolTransactionPayloadSchema,
  type SignerChain,
  type StackrSigner,
} from '@stackr/signer';

import type { ChromeStorageArea } from '../chrome-types.js';
import {
  CHAIN_LABELS,
  GRANTS_STORAGE_KEY,
  normalizeSiteOrigin,
  parseGrants,
  WALLET_CHAINS,
  type Grants,
} from '../grants.js';
import { INPAGE_REQUEST_TIMEOUT_MS } from '../inpage/bridge.js';
import { ProviderRpcError, RPC_ERROR_CODES } from '../rpc-errors.js';
import { PENDING_STORAGE_KEY } from '../storage-keys.js';
import { checkPsbtOwnInputs } from './psbt-asset-check.js';
import { splitSignerWarnings } from './signer-warnings.js';

/**
 * Multi-chain RPC router for the Stackr MV3 extension background service worker.
 *
 * Implements Leather/WBIP-004 (BTC), SIP-030 (STX), EIP-1193/EIP-6963 (ETH),
 * and SOL/SUI methods behind browser-verified `sender.origin` permission grants
 * and an explicit pending-approval queue.
 */
export type SupportedRpcMethod =
  | 'getAddresses'
  | 'leather_getAddresses'
  | 'leather_signMessage'
  | 'leather_signPsbt'
  | 'signMessage'
  | 'btc_getAddresses'
  | 'btc_signMessage'
  | 'signPsbt'
  | 'stx_getAddresses'
  | 'stx_signMessage'
  | 'stx_signTransaction'
  | 'eth_requestAccounts'
  | 'eth_accounts'
  | 'eth_chainId'
  | 'personal_sign'
  | 'eth_signTypedData_v4'
  | 'sol_connect'
  | 'sol_getAddress'
  | 'sol_signMessage'
  | 'sol_signTransaction'
  | 'sui_getAddress'
  | 'sui_signMessage';

export type ApprovalKind = 'connect' | 'sign';

export interface PendingApproval {
  id: string;
  origin: string;
  kind: ApprovalKind;
  chain: SignerChain;
  /** Chains a connect request would share; the single chain for a signing request. */
  chains: SignerChain[];
  method: SupportedRpcMethod;
  summary: string;
  /** What the site asked for, shown as quoted text: it may hold site-chosen words. */
  payloadDisplay: string;
  /** Warnings the wallet wrote about this request; never site text. */
  warnings: string[];
  createdAt: string;
}

export interface ApprovedOrigin {
  origin: string;
  chains: SignerChain[];
}

interface QueuedEntry {
  approval: PendingApproval;
  execute: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  expiry: ReturnType<typeof setTimeout>;
}

export interface RpcRouterStorage {
  /** Persistent: site grants. */
  local: ChromeStorageArea;
  /** Cleared when the browser closes: the pending request list. */
  session: ChromeStorageArea;
}

export interface RpcRouter {
  /** Settles once stored grants are loaded and stale requests are cleared. */
  readonly ready: Promise<void>;
  isOriginApproved(origin: string, chain?: SignerChain): boolean;
  approveOrigin(origin: string, chains?: readonly SignerChain[]): Promise<void>;
  revokeOrigin(origin: string): Promise<void>;
  rejectAllPending(error: ProviderRpcError): Promise<void>;
  listApprovedOrigins(): ApprovedOrigin[];
  listPendingApprovals(): PendingApproval[];
  resolveApproval(id: string, approved: boolean): Promise<void>;
  handleRpc(input: { origin: string; method: string; params?: unknown }): Promise<unknown>;
}

export { PENDING_STORAGE_KEY };
/** A site may have this many requests waiting; more are refused until it gets answers. */
export const MAX_PENDING_PER_ORIGIN = 5;
/** A little longer than the page waits, so the page gives up first and the slot frees soon after. */
export const PENDING_REQUEST_TTL_MS = INPAGE_REQUEST_TIMEOUT_MS + 30_000;

const DEFAULT_ETH_CHAIN_ID = '0x1';

type ConnectMethod =
  | 'eth_requestAccounts'
  | 'getAddresses'
  | 'leather_getAddresses'
  | 'btc_getAddresses'
  | 'stx_getAddresses'
  | 'sol_connect'
  | 'sol_getAddress'
  | 'sui_getAddress';

function requireOrigin(origin: string): string {
  const normalized = normalizeSiteOrigin(origin);
  if (normalized === null) {
    throw new Error('Rejected RPC request from unverified or non-HTTPS origin');
  }
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function connectChains(method: ConnectMethod): SignerChain[] {
  switch (method) {
    case 'eth_requestAccounts':
      return ['eth'];
    case 'stx_getAddresses':
      return ['stx'];
    case 'sol_connect':
    case 'sol_getAddress':
      return ['sol'];
    case 'sui_getAddress':
      return ['sui'];
    case 'btc_getAddresses':
      return ['btc'];
    case 'getAddresses':
    case 'leather_getAddresses':
      return ['btc', 'stx'];
  }
}

/** Plain words for a connect prompt: exactly what the site gets. */
export function describeConnectGrant(origin: string, chains: readonly SignerChain[]): string {
  const names = chains.map((chain) => CHAIN_LABELS[chain]).join(', ');
  return [
    `${origin} will see your public address on: ${names}.`,
    `It can then ask you to sign ${names} messages and transactions. Each request asks you first.`,
    'Other chains stay hidden from this site.',
  ].join('\n');
}

/** Chain each signing method needs; Leather `signMessage` picks its chain from params. */
const SIGNING_METHOD_CHAINS: ReadonlyMap<string, SignerChain> = new Map<string, SignerChain>([
  ['btc_signMessage', 'btc'],
  ['signPsbt', 'btc'],
  ['leather_signPsbt', 'btc'],
  ['stx_signMessage', 'stx'],
  ['stx_signTransaction', 'stx'],
  ['personal_sign', 'eth'],
  ['eth_signTypedData_v4', 'eth'],
  ['sol_signMessage', 'sol'],
  ['sol_signTransaction', 'sol'],
  ['sui_signMessage', 'sui'],
]);

function isConnectMethod(method: string): method is ConnectMethod {
  return (
    method === 'eth_requestAccounts' ||
    method === 'getAddresses' ||
    method === 'leather_getAddresses' ||
    method === 'btc_getAddresses' ||
    method === 'stx_getAddresses' ||
    method === 'sol_connect' ||
    method === 'sol_getAddress' ||
    method === 'sui_getAddress'
  );
}

function extractPsbtBase64(rec: Record<string, unknown>): string {
  if (typeof rec.psbtBase64 === 'string' && rec.psbtBase64.length > 0) {
    return rec.psbtBase64;
  }
  if (typeof rec.hex === 'string' && rec.hex.length > 0) {
    return hexToBase64(rec.hex);
  }
  return '';
}

function base64ToHex(value: string): string {
  const binary = atob(value);
  let out = '';
  for (let i = 0; i < binary.length; i += 1) {
    out += binary.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return out;
}

function parseSignAtIndex(value: unknown, method: string): number[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${method} signAtIndex must be a non-negative integer or array of indices`);
    }
    return [value];
  }
  if (Array.isArray(value) && value.length > 0) {
    const indices: number[] = [];
    for (const item of value) {
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 0) {
        throw new Error(`${method} signAtIndex must be a non-negative integer or array of indices`);
      }
      indices.push(item);
    }
    return indices;
  }
  throw new Error(`${method} signAtIndex must be a non-negative integer or array of indices`);
}

function validateLeatherSignMessageParams(
  rec: Record<string, unknown>,
  method: string
): { targetChain: 'btc' | 'stx'; message: string } {
  const message = typeof rec.message === 'string' ? rec.message : '';
  if (message === '') {
    throw new Error(`${method} requires a non-empty message`);
  }

  if (rec.account !== undefined && rec.account !== 0) {
    throw new Error(`${method} only supports account index 0`);
  }

  if (rec.chain !== undefined && rec.chain !== 'btc' && rec.chain !== 'stx') {
    throw new Error(`Unsupported ${method} chain: ${String(rec.chain)}`);
  }
  if (rec.symbol !== undefined && rec.symbol !== 'BTC' && rec.symbol !== 'STX') {
    throw new Error(`Unsupported ${method} symbol: ${String(rec.symbol)}`);
  }

  const targetChain: 'btc' | 'stx' =
    rec.chain === 'stx' || rec.symbol === 'STX' || rec.network === 'stacks' ? 'stx' : 'btc';

  if (targetChain === 'btc') {
    if (rec.network !== undefined && rec.network !== 'mainnet' && rec.network !== 'bitcoin') {
      throw new Error(`Unsupported ${method} network: ${String(rec.network)}`);
    }
    if (rec.type !== undefined && rec.type !== 'bip322') {
      throw new Error(`Unsupported ${method} signature type: ${String(rec.type)}`);
    }
    if (rec.paymentType !== undefined && rec.paymentType !== 'p2tr') {
      throw new Error(`Unsupported ${method} paymentType: ${String(rec.paymentType)}`);
    }
  } else {
    if (rec.network !== undefined && rec.network !== 'mainnet' && rec.network !== 'stacks') {
      throw new Error(`Unsupported ${method} network: ${String(rec.network)}`);
    }
    if (rec.type !== undefined) {
      throw new Error(`Unsupported ${method} signature type for Stacks: ${String(rec.type)}`);
    }
    if (rec.paymentType !== undefined) {
      throw new Error(`Unsupported ${method} paymentType for Stacks: ${String(rec.paymentType)}`);
    }
  }

  return { targetChain, message };
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toHexDecodeUtf8(maybeHex: string): string {
  if (!maybeHex.startsWith('0x') || maybeHex.length % 2 !== 0) {
    return maybeHex;
  }
  const hexBody = maybeHex.slice(2);
  if (!/^[0-9a-fA-F]+$/.test(hexBody)) return maybeHex;
  const bytes = new Uint8Array(hexBody.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hexBody.slice(i * 2, i * 2 + 2), 16);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Decoding these bytes would change them, and the signature would not match.
    throw new Error('Stackr Wallet can only sign readable text messages');
  }
}

function parseJsonText(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    throw new ProviderRpcError(RPC_ERROR_CODES.invalidParams, 'Typed data is not valid JSON');
  }
}

function hexToBase64(value: string): string {
  if (!/^(?:[0-9a-fA-F]{2})+$/.test(value)) return '';
  let binary = '';
  for (let i = 0; i < value.length; i += 2) {
    binary += String.fromCharCode(Number.parseInt(value.slice(i, i + 2), 16));
  }
  return btoa(binary);
}

export function createRpcRouter(deps: {
  signer: StackrSigner;
  isUnlocked: () => boolean | Promise<boolean>;
  makeId?: () => string;
  /** Called once per queued request, so the caller can open the prompt. */
  onApprovalQueued?: () => void;
  /** Called after any request leaves the queue, with how many remain. */
  onQueueChanged?: (remaining: number) => void;
  /** Leave out for an in-memory router (tests). */
  storage?: RpcRouterStorage;
  /**
   * Resolves false when stored grants cannot be trusted, such as when web
   * pages could have written to local storage. The router then starts with none.
   */
  trustStoredGrants?: Promise<boolean>;
  /** Called when a site loses chains, so its open tabs can be told. */
  onGrantsRemoved?: (origin: string, chains: SignerChain[]) => void;
  requestTtlMs?: number;
  /** Checks the wallet's own PSBT inputs for inscriptions and runes. Leave out for none. */
  btcIndexer?: BtcUtxoAssetIndexer;
}): RpcRouter {
  let grants: Grants = {};
  const pending = new Map<string, QueuedEntry>();
  /** Ids an approval is running for, so a second click does nothing. */
  const resolving = new Set<string>();
  /** Counts revokes per origin, so a connect that was running then does not grant. */
  const revocations = new Map<string, number>();
  const requestTtlMs = deps.requestTtlMs ?? PENDING_REQUEST_TTL_MS;
  let seq = 0;

  const makeId =
    deps.makeId ??
    (() => {
      seq += 1;
      return `req-${Date.now()}-${seq}`;
    });

  async function load(): Promise<void> {
    if (deps.storage === undefined) return;
    const trusted = deps.trustStoredGrants === undefined ? true : await deps.trustStoredGrants;
    const stored = trusted ? await deps.storage.local.get(GRANTS_STORAGE_KEY) : {};
    // Merge so a grant made before loading finished is kept.
    grants = { ...parseGrants(stored[GRANTS_STORAGE_KEY]), ...grants };
    // Requests left from a stopped worker have lost their caller; drop them.
    await deps.storage.session.remove(PENDING_STORAGE_KEY);
  }

  const ready = load();

  async function persistGrants(): Promise<void> {
    if (deps.storage === undefined) return;
    await deps.storage.local.set({ [GRANTS_STORAGE_KEY]: grants });
  }

  async function persistPending(): Promise<void> {
    if (deps.storage === undefined) return;
    await deps.storage.session.set({
      [PENDING_STORAGE_KEY]: [...pending.values()].map((entry) => entry.approval),
    });
  }

  function hasGrant(origin: string, chain?: SignerChain): boolean {
    const chains = grants[origin];
    if (chains === undefined || chains.length === 0) return false;
    return chain === undefined || chains.includes(chain);
  }

  async function addGrant(origin: string, chains: readonly SignerChain[]): Promise<void> {
    const current = grants[origin] ?? [];
    const merged = [...current];
    for (const chain of chains) {
      if (!merged.includes(chain)) merged.push(chain);
    }
    grants = { ...grants, [origin]: merged };
    await persistGrants();
  }

  async function requireUnlocked(): Promise<void> {
    if (!(await deps.isUnlocked())) {
      throw new ProviderRpcError(
        RPC_ERROR_CODES.unauthorized,
        'Stackr Wallet is locked. Unlock the extension to continue.'
      );
    }
  }

  async function requireOwnEthAccount(requested: unknown): Promise<string> {
    const { address } = await deps.signer.getAccount('eth', 0);
    if (typeof requested !== 'string' || requested.toLowerCase() !== address.toLowerCase()) {
      throw new ProviderRpcError(
        RPC_ERROR_CODES.unauthorized,
        'The requested account does not belong to this wallet'
      );
    }
    return address;
  }

  /**
   * What a PSBT prompt shows: the description, then the wallet's warnings
   * about any of its own coins the transaction spends. Throws when a coin
   * cannot be checked, so the request is never queued.
   */
  async function describeDappPsbt(
    psbtBase64: string,
    signAtIndex: number[] | undefined
  ): Promise<{ payloadDisplay: string; warnings: string[] }> {
    const { publicKey, address } = await deps.signer.getAccount('btc', 0);
    const described = splitSignerWarnings(
      describeBtcPsbt(
        psbtBase64,
        publicKey,
        signAtIndex !== undefined ? { signAtIndex } : undefined
      )
    );
    const assetWarnings = await checkPsbtOwnInputs({
      ownInputs: listBtcPsbtOwnInputs(psbtBase64, publicKey),
      address,
      indexer: deps.btcIndexer ?? unconfiguredUtxoAssetIndexer,
    });
    return {
      payloadDisplay: described.payloadDisplay,
      warnings: [...described.warnings, ...assetWarnings],
    };
  }

  function settle(id: string): QueuedEntry | undefined {
    const entry = pending.get(id);
    if (entry === undefined) return undefined;
    pending.delete(id);
    resolving.delete(id);
    clearTimeout(entry.expiry);
    void persistPending();
    deps.onQueueChanged?.(pending.size);
    return entry;
  }

  function rejectWhere(predicate: (approval: PendingApproval) => boolean, error: Error): void {
    for (const [id, entry] of [...pending.entries()]) {
      if (!predicate(entry.approval)) continue;
      settle(id);
      entry.reject(error);
    }
  }

  function queue(
    approval: Omit<PendingApproval, 'id' | 'createdAt'>,
    execute: () => Promise<unknown>
  ): Promise<unknown> {
    const waiting = [...pending.values()].filter(
      (entry) => entry.approval.origin === approval.origin
    ).length;
    if (waiting >= MAX_PENDING_PER_ORIGIN) {
      return Promise.reject(
        new ProviderRpcError(
          RPC_ERROR_CODES.resourceUnavailable,
          'Too many requests are waiting from this site. Answer them in Stackr Wallet first.'
        )
      );
    }
    const id = makeId();
    const fullApproval: PendingApproval = {
      ...approval,
      id,
      createdAt: new Date().toISOString(),
    };
    return new Promise((resolve, reject) => {
      // The page stops waiting after its own timeout; free the slot soon after.
      const expiry = setTimeout(() => {
        const entry = settle(id);
        entry?.reject(
          new ProviderRpcError(
            RPC_ERROR_CODES.disconnected,
            'This request expired before it was answered. Try it again.'
          )
        );
      }, requestTtlMs);
      pending.set(id, { approval: fullApproval, execute, resolve, reject, expiry });
      void persistPending();
      deps.onApprovalQueued?.();
    });
  }

  function revocationCount(origin: string): number {
    return revocations.get(origin) ?? 0;
  }

  /** Queue a signing request; the origin must hold a grant for its chain. */
  function enqueue(
    approval: Omit<PendingApproval, 'id' | 'createdAt' | 'kind' | 'chains' | 'warnings'> & {
      warnings?: string[];
    },
    execute: () => Promise<unknown>
  ): Promise<unknown> {
    if (!hasGrant(approval.origin, approval.chain)) {
      return Promise.reject(
        new ProviderRpcError(
          RPC_ERROR_CODES.unauthorized,
          `${approval.origin} is not connected to ${CHAIN_LABELS[approval.chain]}. Call a connect method first.`
        )
      );
    }
    return queue(
      { ...approval, kind: 'sign', chains: [approval.chain], warnings: approval.warnings ?? [] },
      execute
    );
  }

  return {
    ready,
    isOriginApproved: (origin, chain) => hasGrant(origin, chain),
    async approveOrigin(origin, chains = WALLET_CHAINS) {
      await addGrant(requireOrigin(origin), chains);
    },
    async revokeOrigin(origin) {
      await ready;
      revocations.set(origin, revocationCount(origin) + 1);
      const { [origin]: removed, ...rest } = grants;
      grants = rest;
      rejectWhere(
        (approval) => approval.origin === origin,
        new ProviderRpcError(RPC_ERROR_CODES.unauthorized, 'Access for this site was removed')
      );
      await persistGrants();
      if (removed !== undefined && removed.length > 0) deps.onGrantsRemoved?.(origin, removed);
    },
    async rejectAllPending(error) {
      rejectWhere(() => true, error);
      await persistPending();
    },
    listApprovedOrigins: () =>
      Object.entries(grants)
        .filter(([, chains]) => chains.length > 0)
        .map(([origin, chains]) => ({ origin, chains: [...chains] })),
    listPendingApprovals: () => [...pending.values()].map((entry) => entry.approval),

    async resolveApproval(id, approved) {
      const entry = pending.get(id);
      if (entry === undefined || resolving.has(id)) {
        throw new Error('This request is no longer waiting. It may have been answered or expired.');
      }
      if (!approved) {
        settle(id);
        entry.reject(new ProviderRpcError(RPC_ERROR_CODES.userRejected, 'User rejected request'));
        return;
      }
      // Claim the request before any await, so a second Approve cannot run it twice.
      resolving.add(id);
      let unlocked: boolean;
      try {
        unlocked = await deps.isUnlocked();
      } finally {
        resolving.delete(id);
      }
      // A revoke, lock, expiry or the window closing may have settled it meanwhile.
      if (pending.get(id) !== entry) {
        throw new Error('This request is no longer waiting. It may have been answered or expired.');
      }
      if (!unlocked) {
        throw new Error('Unlock Stackr Wallet before approving this request.');
      }
      const { approval } = entry;
      if (approval.kind === 'sign' && !hasGrant(approval.origin, approval.chain)) {
        settle(id);
        entry.reject(
          new ProviderRpcError(RPC_ERROR_CODES.unauthorized, 'Access for this site was removed')
        );
        throw new Error('This site is no longer connected, so the request was rejected.');
      }
      settle(id);
      try {
        const result = await entry.execute();
        entry.resolve(result);
      } catch (err) {
        entry.reject(err instanceof Error ? err : new Error('Signing failed'));
      }
    },

    async handleRpc({ origin: rawOrigin, method, params }) {
      const origin = requireOrigin(rawOrigin);
      await ready;

      if (method === 'eth_chainId') {
        return DEFAULT_ETH_CHAIN_ID;
      }

      if (method === 'eth_accounts') {
        if (!(await deps.isUnlocked()) || !hasGrant(origin, 'eth')) return [];
        const eth = await deps.signer.getAccount('eth', 0);
        return [eth.address];
      }

      if (method === 'sol_connect' && asRecord(params).onlyIfTrusted === true) {
        if (!(await deps.isUnlocked()) || !hasGrant(origin, 'sol')) {
          throw new ProviderRpcError(
            RPC_ERROR_CODES.unauthorized,
            'Origin is not trusted for silent Solana connection'
          );
        }
        const sol = await deps.signer.getAccount('sol', 0);
        return { address: sol.address, publicKey: sol.publicKey };
      }

      // Connection / address discovery methods
      if (isConnectMethod(method)) {
        const returnForMethod = async () => {
          switch (method) {
            case 'eth_requestAccounts': {
              const eth = await deps.signer.getAccount('eth', 0);
              return [eth.address];
            }
            case 'btc_getAddresses': {
              const btc = await deps.signer.getAccount('btc', 0);
              return {
                addresses: [
                  {
                    symbol: 'BTC',
                    type: 'p2tr',
                    address: btc.address,
                    publicKey: btc.publicKey,
                    derivationPath: btc.path,
                  },
                ],
              };
            }
            case 'stx_getAddresses': {
              const stx = await deps.signer.getAccount('stx', 0);
              return {
                addresses: [
                  {
                    symbol: 'STX',
                    address: stx.address,
                    publicKey: stx.publicKey,
                    derivationPath: stx.path,
                  },
                ],
              };
            }
            case 'sol_connect':
            case 'sol_getAddress': {
              const sol = await deps.signer.getAccount('sol', 0);
              return { address: sol.address, publicKey: sol.publicKey };
            }
            case 'sui_getAddress': {
              const sui = await deps.signer.getAccount('sui', 0);
              return { address: sui.address, publicKey: sui.publicKey };
            }
            case 'getAddresses':
            case 'leather_getAddresses': {
              const [btc, stx] = await Promise.all([
                deps.signer.getAccount('btc', 0),
                deps.signer.getAccount('stx', 0),
              ]);
              return {
                addresses: [
                  {
                    symbol: 'BTC',
                    type: 'p2tr',
                    address: btc.address,
                    publicKey: btc.publicKey,
                    derivationPath: btc.path,
                  },
                  {
                    symbol: 'STX',
                    address: stx.address,
                    publicKey: stx.publicKey,
                    derivationPath: stx.path,
                  },
                ],
              };
            }
          }
        };

        const chains = connectChains(method);
        const unlocked = await deps.isUnlocked();
        if (unlocked && chains.every((chain) => hasGrant(origin, chain))) {
          return returnForMethod();
        }

        // A locked wallet queues the request too: the prompt opens on the
        // unlock screen and shows the request once the user unlocks.
        const [firstChain = 'eth'] = chains;
        const revokedBefore = revocationCount(origin);
        return queue(
          {
            origin,
            kind: 'connect',
            chain: firstChain,
            chains,
            method,
            summary: `Connect ${origin}`,
            payloadDisplay: describeConnectGrant(origin, chains),
            warnings: [],
          },
          async () => {
            // Derive first: a failed derivation must not leave a grant behind.
            const result = await returnForMethod();
            if (revocationCount(origin) !== revokedBefore) {
              throw new ProviderRpcError(
                RPC_ERROR_CODES.unauthorized,
                'Access for this site was removed'
              );
            }
            await addGrant(origin, chains);
            return result;
          }
        );
      }

      const requiredChain = SIGNING_METHOD_CHAINS.get(method);
      if (!hasGrant(origin, requiredChain)) {
        throw new ProviderRpcError(
          RPC_ERROR_CODES.unauthorized,
          `Origin ${origin} is not connected. Call a connect method first.`
        );
      }

      await requireUnlocked();

      // Signing methods ALWAYS require explicit user approval in the queue
      switch (method) {
        case 'btc_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('btc_signMessage requires a non-empty message');
          return enqueue(
            {
              origin,
              chain: 'btc',
              method,
              summary: 'Sign Bitcoin message (BIP-340)',
              payloadDisplay: message,
            },
            () => deps.signer.signMessage('btc', 0, message)
          );
        }

        case 'signMessage':
        case 'leather_signMessage': {
          const rec = asRecord(params);
          const { targetChain, message } = validateLeatherSignMessageParams(rec, method);
          const summary =
            targetChain === 'stx'
              ? 'Sign Stacks message (SIP-018)'
              : 'Sign Bitcoin message (BIP-322)';
          return enqueue(
            {
              origin,
              chain: targetChain,
              method,
              summary,
              payloadDisplay: message,
            },
            async () => {
              const [account, signed] = await Promise.all([
                deps.signer.getAccount(targetChain, 0),
                targetChain === 'btc'
                  ? deps.signer.signMessage('btc', 0, message, { format: 'bip322' })
                  : deps.signer.signMessage('stx', 0, message),
              ]);
              return {
                signature: signed.signature,
                publicKey: signed.publicKey,
                address: account.address,
                message,
              };
            }
          );
        }

        case 'signPsbt': {
          const rec = asRecord(params);
          const psbtBase64 = extractPsbtBase64(rec);
          if (psbtBase64 === '') throw new Error('signPsbt requires psbtBase64 or hex');
          const signAtIndex = parseSignAtIndex(rec.signAtIndex, method);
          const { payloadDisplay, warnings } = await describeDappPsbt(psbtBase64, signAtIndex);
          return enqueue(
            {
              origin,
              chain: 'btc',
              method,
              summary: 'Sign Bitcoin PSBT transaction',
              payloadDisplay,
              warnings,
            },
            () =>
              deps.signer.signTransaction('btc', 0, {
                psbtBase64,
                ...(signAtIndex !== undefined ? { signAtIndex } : {}),
              })
          );
        }

        case 'leather_signPsbt': {
          const rec = asRecord(params);
          const psbtBase64 = extractPsbtBase64(rec);
          if (psbtBase64 === '') throw new Error('leather_signPsbt requires psbtBase64 or hex');
          if (rec.broadcast === true) {
            throw new Error('leather_signPsbt does not support automatic broadcast');
          }
          if (rec.account !== undefined && rec.account !== 0) {
            throw new Error('leather_signPsbt only supports account index 0');
          }
          if (rec.network !== undefined && rec.network !== 'mainnet' && rec.network !== 'bitcoin') {
            throw new Error(`Unsupported leather_signPsbt network: ${String(rec.network)}`);
          }
          const signAtIndex = parseSignAtIndex(rec.signAtIndex, method);
          const { payloadDisplay, warnings } = await describeDappPsbt(psbtBase64, signAtIndex);
          return enqueue(
            {
              origin,
              chain: 'btc',
              method,
              summary: 'Sign Bitcoin PSBT transaction',
              payloadDisplay,
              warnings,
            },
            async () => {
              const signed = await deps.signer.signTransaction('btc', 0, {
                psbtBase64,
                ...(signAtIndex !== undefined ? { signAtIndex } : {}),
                finalize: false,
              });
              if (signed.kind === 'transaction') {
                return {
                  ...signed,
                  hex: base64ToHex(signed.signedTransaction),
                };
              }
              return signed;
            }
          );
        }

        case 'stx_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('stx_signMessage requires a non-empty message');
          return enqueue(
            {
              origin,
              chain: 'stx',
              method,
              summary: 'Sign Stacks message (SIP-018)',
              payloadDisplay: message,
            },
            () => deps.signer.signMessage('stx', 0, message)
          );
        }

        case 'stx_signTransaction': {
          const rec = asRecord(params);
          const transactionHex = typeof rec.transactionHex === 'string' ? rec.transactionHex : '';
          if (transactionHex === '') {
            throw new Error('stx_signTransaction requires transactionHex');
          }
          const { payloadDisplay, warnings } = splitSignerWarnings(
            describeStxTransaction(transactionHex)
          );
          return enqueue(
            {
              origin,
              chain: 'stx',
              method,
              summary: 'Sign Stacks transaction',
              payloadDisplay,
              warnings,
            },
            () => deps.signer.signTransaction('stx', 0, { transactionHex })
          );
        }

        case 'personal_sign': {
          const arr = asArray(params);
          const rawMsg = typeof arr[0] === 'string' ? arr[0] : '';
          if (rawMsg === '') throw new Error('personal_sign requires a message');
          const decoded = toHexDecodeUtf8(rawMsg);
          await requireOwnEthAccount(arr[1]);
          return enqueue(
            {
              origin,
              chain: 'eth',
              method,
              summary: 'Sign Ethereum message (EIP-191)',
              payloadDisplay: decoded,
            },
            async () => (await deps.signer.signMessage('eth', 0, decoded)).signature
          );
        }

        case 'eth_signTypedData_v4': {
          const arr = asArray(params);
          const rawData = arr[1];
          const parsedJson: unknown =
            typeof rawData === 'string' ? parseJsonText(rawData) : rawData;
          const typedData = EthTypedDataPayloadSchema.parse(parsedJson);
          const account = await requireOwnEthAccount(arr[0]);
          // The prompt shows, and the signer gets, only what the signature covers.
          const { display, warnings, signable } = describeEthTypedData(typedData, account);
          return enqueue(
            {
              origin,
              chain: 'eth',
              method,
              summary: 'Sign Ethereum typed data (EIP-712)',
              payloadDisplay: display,
              warnings,
            },
            async () => (await deps.signer.signTypedData('eth', 0, signable)).signature
          );
        }

        case 'sol_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('sol_signMessage requires a message');
          return enqueue(
            {
              origin,
              chain: 'sol',
              method,
              summary: 'Sign Solana message',
              payloadDisplay: message,
            },
            async () => {
              const [account, signed] = await Promise.all([
                deps.signer.getAccount('sol', 0),
                deps.signer.signMessage('sol', 0, message),
              ]);
              return {
                signature: signed.signature,
                publicKey: signed.publicKey,
                address: account.address,
              };
            }
          );
        }

        case 'sol_signTransaction': {
          const rec = asRecord(params);
          const parsed = SolTransactionPayloadSchema.safeParse({
            messageBase64: rec.messageBase64,
          });
          if (!parsed.success) {
            throw new Error('sol_signTransaction requires a valid base64 messageBase64 payload');
          }
          const { messageBase64 } = parsed.data;
          const { address } = await deps.signer.getAccount('sol', 0);
          const { payloadDisplay, warnings } = splitSignerWarnings(
            describeSolTransaction(messageBase64, address)
          );
          return enqueue(
            {
              origin,
              chain: 'sol',
              method,
              summary: 'Sign Solana transaction',
              payloadDisplay,
              warnings,
            },
            async () => {
              const [account, signed] = await Promise.all([
                deps.signer.getAccount('sol', 0),
                deps.signer.signTransaction('sol', 0, { messageBase64 }),
              ]);
              if (signed.kind === 'signature') {
                return {
                  ...signed,
                  address: account.address,
                };
              }
              return signed;
            }
          );
        }

        case 'sui_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('sui_signMessage requires a message');
          return enqueue(
            {
              origin,
              chain: 'sui',
              method,
              summary: 'Sign Sui personal message',
              payloadDisplay: message,
            },
            () => deps.signer.signMessage('sui', 0, message)
          );
        }

        default:
          throw new ProviderRpcError(
            RPC_ERROR_CODES.unsupportedMethod,
            `Unsupported RPC method: ${method}`
          );
      }
    },
  };
}
