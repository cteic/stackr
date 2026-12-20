import type { SignerChain } from '@stackr/signer';

import { WALLET_CHAINS } from './grants.js';

/**
 * Envelopes for the page bridge: inpage script, content script and the
 * background reply. Checked with plain type guards so the scripts injected
 * into every page stay small.
 */
export const DAPP_RPC_CHANNEL = 'stackr:dapp-rpc';
/** Worker to content script, over `chrome.tabs.sendMessage`. */
export const WALLET_EVENT_CHANNEL = 'stackr:wallet-event';
/** Inpage to content script, over `window.postMessage`. */
export const INPAGE_SOURCE = 'stackr-inpage';
/** Content script to inpage, over `window.postMessage`. */
export const CONTENT_SOURCE = 'stackr-content';

export type DappRpcResponse =
  { ok: true; result?: unknown } | { ok: false; error: string; code: number };

export interface InpageRequest {
  source: typeof INPAGE_SOURCE;
  id: string;
  method: string;
  params?: unknown;
}

export interface ContentReply {
  source: typeof CONTENT_SOURCE;
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
  code?: number;
}

/** Something the page should know: a lost grant, or the wallet locking. */
export type WalletEventBody =
  { event: 'grantsRemoved'; chains: SignerChain[] } | { event: 'locked' };

export type WalletEvent = WalletEventBody & {
  channel: typeof WALLET_EVENT_CHANNEL;
  /** The site the event is for; a tab now showing another site ignores it. */
  origin: string;
};

export type ContentWalletEvent = WalletEventBody & { source: typeof CONTENT_SOURCE };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isOptionalInteger(value: unknown): value is number | undefined {
  return value === undefined || Number.isInteger(value);
}

export function isWalletChain(value: unknown): value is SignerChain {
  return WALLET_CHAINS.some((chain) => chain === value);
}

export function parseDappRpcResponse(value: unknown): DappRpcResponse | null {
  if (!isRecord(value)) return null;
  if (value.ok === true) return { ok: true, result: value.result };
  if (value.ok === false && typeof value.error === 'string' && Number.isInteger(value.code)) {
    const code = typeof value.code === 'number' ? value.code : 0;
    return { ok: false, error: value.error, code };
  }
  return null;
}

export function parseInpageRequest(value: unknown): InpageRequest | null {
  if (!isRecord(value) || value.source !== INPAGE_SOURCE) return null;
  if (typeof value.id !== 'string' || typeof value.method !== 'string') return null;
  return { source: INPAGE_SOURCE, id: value.id, method: value.method, params: value.params };
}

export function parseContentReply(value: unknown): ContentReply | null {
  if (!isRecord(value) || value.source !== CONTENT_SOURCE) return null;
  if (typeof value.id !== 'string' || typeof value.ok !== 'boolean') return null;
  if (!isOptionalString(value.error) || !isOptionalInteger(value.code)) return null;
  const code = typeof value.code === 'number' ? value.code : undefined;
  return {
    source: CONTENT_SOURCE,
    id: value.id,
    ok: value.ok,
    result: value.result,
    error: value.error,
    code,
  };
}

function parseWalletEventBody(value: Record<string, unknown>): WalletEventBody | null {
  if (value.event === 'locked') return { event: 'locked' };
  if (value.event !== 'grantsRemoved' || !Array.isArray(value.chains)) return null;
  const chains = value.chains.filter(isWalletChain);
  if (chains.length !== value.chains.length) return null;
  return { event: 'grantsRemoved', chains };
}

export function parseWalletEvent(value: unknown): WalletEvent | null {
  if (!isRecord(value) || value.channel !== WALLET_EVENT_CHANNEL) return null;
  if (typeof value.origin !== 'string') return null;
  const body = parseWalletEventBody(value);
  if (body === null) return null;
  return { ...body, channel: WALLET_EVENT_CHANNEL, origin: value.origin };
}

export function parseContentWalletEvent(value: unknown): ContentWalletEvent | null {
  if (!isRecord(value) || value.source !== CONTENT_SOURCE) return null;
  const body = parseWalletEventBody(value);
  if (body === null) return null;
  return { ...body, source: CONTENT_SOURCE };
}
