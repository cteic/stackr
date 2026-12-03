'use client';

import { useEffect, useState } from 'react';
import type { SharedResource } from '@/lib/go-wasm';
import { DecoderUnavailableError, sharedDecoder, type Decoder } from './decoder';

export type DecoderState =
  | { status: 'loading' }
  | { status: 'ready'; decoder: Decoder }
  | { status: 'unavailable'; reason: string }
  | { status: 'failed'; detail: string };

/**
 * Holds the shared decoder while the component is mounted. Acquire on mount,
 * release on unmount: the shared resource turns StrictMode's double mount and
 * a quick revisit into one load.
 */
export function useExplainDecoder(resource: SharedResource<Decoder> = sharedDecoder): DecoderState {
  const [state, setState] = useState<DecoderState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    resource.acquire().then(
      decoder => {
        if (active) setState({ status: 'ready', decoder });
      },
      (error: unknown) => {
        if (!active) return;
        if (error instanceof DecoderUnavailableError) {
          setState({ status: 'unavailable', reason: error.message });
        } else {
          setState({
            status: 'failed',
            detail: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
    return () => {
      active = false;
      resource.release();
    };
  }, [resource]);

  return state;
}
