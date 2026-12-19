import { keccak256 } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { isBroadcastOutcomeError } from './broadcast-outcome.js';
import { broadcastBtcTx, broadcastBtcTxOutcome } from './btc-send.js';
import { broadcastEthTxOutcome } from './eth-send.js';
import { broadcastSolTxOutcome } from './sol-send.js';
import { broadcastStxTxOutcome } from './stx-send.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(impl: () => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(impl));
}

describe('broadcast outcomes', () => {
  it('reports a 4xx with a node reject reason as a definite rejection', async () => {
    stubFetch(async () => new Response('dust', { status: 400, statusText: 'Bad Request' }));
    await expect(broadcastBtcTxOutcome('deadbeef')).resolves.toEqual({
      status: 'rejected',
      reason: 'Failed to broadcast BTC transaction: 400 Bad Request — dust',
      httpStatus: 400,
    });
  });

  it('reports a 5xx as uncertain and hands back the signed bytes', async () => {
    stubFetch(async () => new Response('', { status: 503, statusText: 'Unavailable' }));
    const outcome = await broadcastStxTxOutcome('0xdeadbeef');
    expect(outcome).toMatchObject({ status: 'uncertain', signed: 'deadbeef' });
  });

  it('reports a network failure as uncertain', async () => {
    stubFetch(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(broadcastBtcTxOutcome('deadbeef')).resolves.toEqual({
      status: 'uncertain',
      reason: 'BTC broadcast: Network request failed',
      signed: 'deadbeef',
    });
  });

  it('reports a timeout as uncertain', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })
      )
    );
    const pending = broadcastBtcTxOutcome('deadbeef');
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(pending).resolves.toMatchObject({ status: 'uncertain', signed: 'deadbeef' });
    vi.useRealTimers();
  });

  it('separates an ETH node refusal from an already-known transaction', async () => {
    stubFetch(async () =>
      Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'nonce too low' } })
    );
    await expect(broadcastEthTxOutcome('0x02aa')).resolves.toEqual({
      status: 'rejected',
      reason: 'ETH RPC eth_sendRawTransaction error: nonce too low',
    });

    stubFetch(async () =>
      Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'already known' } })
    );
    await expect(broadcastEthTxOutcome('0x02aa')).resolves.toEqual({
      status: 'accepted',
      txid: keccak256('0x02aa'),
    });
  });

  it('reports an unreadable 2xx reply as uncertain, never as rejected', async () => {
    stubFetch(async () => Response.json({ jsonrpc: '2.0', id: 1, result: 'short' }));
    await expect(broadcastSolTxOutcome('AQIDBA==')).resolves.toMatchObject({
      status: 'uncertain',
      signed: 'AQIDBA==',
    });
  });

  it('keeps the legacy throwing API, with the outcome on the error', async () => {
    stubFetch(async () => new Response('', { status: 502, statusText: 'Bad Gateway' }));
    const error: unknown = await broadcastBtcTx('deadbeef').catch((err: unknown) => err);
    expect(isBroadcastOutcomeError(error)).toBe(true);
    if (isBroadcastOutcomeError(error)) {
      expect(error.outcome).toMatchObject({ status: 'uncertain', signed: 'deadbeef' });
    }
  });
});
