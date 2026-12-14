import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BtcHrtError, type LoadedDecoder } from '@cteic/btc-hrt';

import { DecoderUnavailableError } from './decoder';
import { decoderStateFor, useExplainDecoder } from './use-explain-decoder';

const LOADED: LoadedDecoder = {
  goVersion: 'go1.27.4',
  timing: { compileMs: 1, readyMs: 1, totalMs: 2 },
  explain: () => {
    throw new Error('not used');
  },
};

describe('decoderStateFor', () => {
  it('is ready when the load resolves', () => {
    expect(decoderStateFor({ status: 'fulfilled', value: LOADED })).toEqual({
      status: 'ready',
      decoder: LOADED,
    });
  });

  it('is unavailable when the files are absent', () => {
    const reason = new BtcHrtError('load_failed', 'x', {
      cause: new DecoderUnavailableError('missing'),
    });
    expect(decoderStateFor({ status: 'rejected', reason })).toEqual({ status: 'unavailable' });
  });

  it('is failed, with the message, for anything else', () => {
    expect(decoderStateFor({ status: 'rejected', reason: new Error('bad digest') })).toEqual({
      status: 'failed',
      detail: 'bad digest',
    });
    expect(decoderStateFor({ status: 'rejected', reason: 'odd' })).toEqual({
      status: 'failed',
      detail: 'odd',
    });
  });
});

describe('useExplainDecoder', () => {
  afterEach(cleanup);

  it('starts loading and becomes ready', async () => {
    const { result } = renderHook(() => useExplainDecoder(() => Promise.resolve(LOADED)));

    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('becomes unavailable when the load rejects that way', async () => {
    const load = () => Promise.reject(new DecoderUnavailableError('missing'));
    const { result } = renderHook(() => useExplainDecoder(load));

    await waitFor(() => expect(result.current.status).toBe('unavailable'));
  });
});
