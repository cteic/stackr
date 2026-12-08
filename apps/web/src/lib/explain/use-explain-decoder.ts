'use client';

import { useEffect, useState } from 'react';
import type { LoadedDecoder } from '@cteic/btc-hrt';
import { isUnavailable, loadExplainDecoder } from './decoder';

export type DecoderState =
  | { status: 'loading' }
  | { status: 'ready'; decoder: LoadedDecoder }
  | { status: 'unavailable' }
  | { status: 'failed'; detail: string };

/** What a load ended in. Pure, so a test can check every branch without a module. */
export function decoderStateFor(outcome: PromiseSettledResult<LoadedDecoder>): DecoderState {
  if (outcome.status === 'fulfilled') return { status: 'ready', decoder: outcome.value };
  if (isUnavailable(outcome.reason)) return { status: 'unavailable' };
  const { reason } = outcome;
  return { status: 'failed', detail: reason instanceof Error ? reason.message : String(reason) };
}

/**
 * Starts the tab's decoder when the component mounts. The load is shared, so
 * StrictMode's second mount and a revisit reuse it.
 */
export function useExplainDecoder(
  load: () => Promise<LoadedDecoder> = loadExplainDecoder,
): DecoderState {
  const [state, setState] = useState<DecoderState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    load().then(
      decoder => {
        if (active) setState(decoderStateFor({ status: 'fulfilled', value: decoder }));
      },
      (reason: unknown) => {
        if (active) setState(decoderStateFor({ status: 'rejected', reason }));
      },
    );
    return () => {
      active = false;
    };
  }, [load]);

  return state;
}
