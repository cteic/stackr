import { createExplainView, type ExplainView } from '@stackr/features/explain';
import type { OwnedAddress } from '@stackr/features/safety';

import {
  BtcHrtError,
  messageForCode,
  unixSeconds,
  type LoadedDecoder,
  type Network,
} from '@cteic/btc-hrt';

export interface ExplainRequest {
  input: string;
  network: Network;
  nowMs: number;
  owned: readonly OwnedAddress[];
}

export type ExplainOutcome =
  | { status: 'ok'; view: ExplainView }
  | { status: 'error'; code: string; title: string; help: string; detail: string };

export function runExplain(
  decoder: Pick<LoadedDecoder, 'explain'>,
  request: ExplainRequest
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

export function announceOutcome(outcome: ExplainOutcome): string {
  return outcome.status === 'ok' ? outcome.view.announcement : `${outcome.title}. ${outcome.help}`;
}
