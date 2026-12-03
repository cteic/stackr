/**
 * One decode: calls the decoder's explain function, checks the result with
 * isExplainResult, and turns every failure into an error code with a message.
 * Takes the module and the clock as parameters, so a test can pass a fake
 * module and the real one alike.
 */
import {
  isExplainResult,
  messageForCode,
  resultView,
  type ExplainResult,
  type OwnedAddress,
  type ResultView,
} from '@stackr/features/explain';
import { GoCallError, type Guard } from '@/lib/go-wasm';

/** The part of a loaded GoWasmModule a decode needs. */
export interface ExplainModule {
  call: <T>(name: string, args: readonly unknown[], guard: Guard<T>) => T;
}

export const NETWORKS = ['mainnet', 'testnet', 'signet', 'regtest'] as const;

export type Network = (typeof NETWORKS)[number];

export function isNetwork(value: string): value is Network {
  return NETWORKS.some(network => network === value);
}

export interface ExplainRequest {
  input: string;
  /** The address format for transaction outputs. Invoices carry their own network. */
  network: Network;
  /** Whole seconds since the Unix epoch, from the caller's clock. Judges invoice expiry. */
  nowUnix: number;
  /** The user's own Bitcoin addresses, to mark outputs that pay them. */
  owned?: readonly OwnedAddress[];
}

export interface ExplainSuccess {
  status: 'ok';
  result: ExplainResult;
  view: ResultView;
}

export interface ExplainFailure {
  status: 'error';
  code: string;
  title: string;
  help: string;
  /** The decoder's own message, which names the exact fault. */
  detail: string;
}

export type ExplainOutcome = ExplainSuccess | ExplainFailure;

function failure(code: string, detail: string): ExplainFailure {
  return { status: 'error', code, ...messageForCode(code), detail };
}

export function runExplain(module: ExplainModule, request: ExplainRequest): ExplainOutcome {
  try {
    const result = module.call(
      'explain',
      [request.input, { network: request.network, nowUnix: request.nowUnix }],
      isExplainResult,
    );
    return { status: 'ok', result, view: resultView(result, request.owned ?? []) };
  } catch (error) {
    if (error instanceof GoCallError) return failure(error.code, error.detail);
    return failure('internal', error instanceof Error ? error.message : String(error));
  }
}

/** The caller's clock as whole Unix seconds, the unit the decoder takes. */
export function unixSeconds(nowMs: number): number {
  return Math.floor(nowMs / 1000);
}
