/**
 * One decode: calls the loaded decoder, builds the view, and turns every
 * failure into a stable code with words a person can act on. The decoder and
 * the clock are parameters, so a test passes a fake decoder.
 */
import {
  BtcHrtError,
  messageForCode,
  unixSeconds,
  type LoadedDecoder,
  type Network,
} from '@cteic/btc-hrt';
import { createExplainView, type ExplainView } from '@stackr/features/explain';
import type { OwnedAddress } from '@stackr/features/safety';

export interface ExplainRequest {
  input: string;
  /** The address format for transaction outputs. Invoices carry their own network. */
  network: Network;
  /** The caller's clock in milliseconds. The decoder never reads one itself. */
  nowMs: number;
  /** The user's own Bitcoin addresses, to mark outputs that pay or imitate them. */
  owned: readonly OwnedAddress[];
}

export type ExplainOutcome =
  | { status: 'ok'; view: ExplainView }
  | { status: 'error'; code: string; title: string; help: string; detail: string };

export function runExplain(
  decoder: Pick<LoadedDecoder, 'explain'>,
  request: ExplainRequest,
): ExplainOutcome {
  try {
    const result = decoder.explain(request.input, {
      nowUnix: unixSeconds(request.nowMs),
      network: request.network,
    });
    return { status: 'ok', view: createExplainView(result, request.owned) };
  } catch (error) {
    if (error instanceof BtcHrtError) {
      return {
        status: 'error',
        code: error.code,
        ...messageForCode(error.code),
        detail: error.detail,
      };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { status: 'error', code: 'internal', ...messageForCode('internal'), detail };
  }
}

/** What the live region says after a decode. */
export function announceOutcome(outcome: ExplainOutcome): string {
  return outcome.status === 'ok' ? outcome.view.announcement : `${outcome.title}. ${outcome.help}`;
}
