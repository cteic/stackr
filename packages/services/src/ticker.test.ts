import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createKrakenTickerWs, parseTickerFrame, type KrakenTickerMessage } from './ticker';

function tickerFrame(
  last: number | undefined,
  type: 'snapshot' | 'update' = 'update'
): KrakenTickerMessage {
  return {
    channel: 'ticker',
    type,
    data: [{ symbol: 'BTC/USD', last }],
  };
}

describe('parseTickerFrame', () => {
  it('extracts the last trade price from a ticker snapshot frame', () => {
    expect(parseTickerFrame(tickerFrame(65_000.5, 'snapshot'))).toBe(65_000.5);
  });

  it('extracts the last trade price from a ticker update frame', () => {
    expect(parseTickerFrame(tickerFrame(64_980.25))).toBe(64_980.25);
  });

  it('ignores non-ticker frames (heartbeat, subscribe acks, book)', () => {
    expect(parseTickerFrame({ channel: 'heartbeat' })).toBeNull();
    expect(parseTickerFrame({ channel: 'status', data: [{}] })).toBeNull();
    expect(parseTickerFrame({ channel: 'book', data: [{ last: 1 }] })).toBeNull();
  });

  it('returns null when the frame carries no usable last price', () => {
    expect(parseTickerFrame({ channel: 'ticker', data: [] })).toBeNull();
    expect(parseTickerFrame({ channel: 'ticker', data: [{ symbol: 'BTC/USD' }] })).toBeNull();
    expect(parseTickerFrame(tickerFrame(Number.NaN))).toBeNull();
    expect(parseTickerFrame(tickerFrame(Number.POSITIVE_INFINITY))).toBeNull();
  });

  it('passes through any finite price, including zero', () => {
    // The finite check only rejects NaN/Infinity; a genuine numeric price
    // (even 0) flows through unchanged.
    expect(parseTickerFrame(tickerFrame(0))).toBe(0);
  });
});

describe('createKrakenTickerWs', () => {
  class FakeWebSocket {
    static instances: FakeWebSocket[] = [];
    sent: string[] = [];
    closed = false;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: (() => void) | null = null;

    constructor(readonly url: string) {
      FakeWebSocket.instances.push(this);
    }

    send(data: string) {
      this.sent.push(data);
    }

    close() {
      this.closed = true;
    }
  }

  function latestSocket(): FakeWebSocket {
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error('no socket opened');
    return socket;
  }

  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('subscribes to the ticker channel for the pair once the socket opens', () => {
    createKrakenTickerWs('BTC/USD', () => undefined);
    latestSocket().onopen?.();

    expect(JSON.parse(latestSocket().sent[0] ?? '{}')).toEqual({
      method: 'subscribe',
      params: { channel: 'ticker', symbol: ['BTC/USD'] },
    });
  });

  it('emits a tick for a usable price and skips frames without one', () => {
    const ticks: unknown[] = [];
    createKrakenTickerWs('BTC/USD', (tick) => ticks.push(tick));

    latestSocket().onmessage?.({ data: JSON.stringify(tickerFrame(65_000)) });
    latestSocket().onmessage?.({ data: JSON.stringify(tickerFrame(undefined)) });
    latestSocket().onmessage?.({ data: 'not json' });

    expect(ticks).toEqual([{ timestamp: 1_700_000_000_000, price: 65_000 }]);
  });

  it('reconnects after an unexpected close and gives up after five tries', () => {
    createKrakenTickerWs('BTC/USD', () => undefined);

    for (let attempt = 0; attempt < 6; attempt += 1) {
      latestSocket().onclose?.();
      vi.advanceTimersByTime(15_000);
    }

    expect(FakeWebSocket.instances).toHaveLength(6);
  });

  it('restores the feed on the replacement socket', () => {
    const ticks: unknown[] = [];
    createKrakenTickerWs('BTC/USD', (tick) => ticks.push(tick));
    const first = latestSocket();

    first.onclose?.();
    vi.advanceTimersByTime(15_000);
    const replacement = latestSocket();
    replacement.onopen?.();
    replacement.onmessage?.({ data: JSON.stringify(tickerFrame(65_000)) });

    expect(replacement).not.toBe(first);
    expect(JSON.parse(replacement.sent[0] ?? '{}')).toEqual({
      method: 'subscribe',
      params: { channel: 'ticker', symbol: ['BTC/USD'] },
    });
    expect(ticks).toEqual([{ timestamp: 1_700_000_015_000, price: 65_000 }]);
  });

  it('stops reconnecting once closed by the caller', () => {
    const feed = createKrakenTickerWs('BTC/USD', () => undefined);
    latestSocket().onclose?.();

    feed.close();
    vi.advanceTimersByTime(15_000);
    latestSocket().onclose?.();
    vi.advanceTimersByTime(15_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(latestSocket().closed).toBe(true);
  });

  it('closes the socket when no reconnect is pending', () => {
    const feed = createKrakenTickerWs('BTC/USD', () => undefined);

    feed.close();

    expect(latestSocket().closed).toBe(true);
  });
});
