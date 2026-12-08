import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  applyBookFrame,
  bookStateToLadders,
  createBookState,
  createKrakenOrderBookWs,
  generateMockOrderBook,
  serializeOrderBook,
  type KrakenWebSocketMessage,
} from './orderbook';

describe('serializeOrderBook', () => {
  it('sorts bids descending, asks ascending, and accumulates depth from the top', () => {
    const book = serializeOrderBook(
      [
        [100, 1],
        [102, 2],
        [101, 3],
      ],
      [
        [105, 1],
        [103, 2],
        [104, 3],
      ],
      'BTC/USD'
    );

    expect(book.bids.map((b) => b.price)).toEqual([102, 101, 100]);
    expect(book.bids.map((b) => b.cumulativeAmount)).toEqual([2, 5, 6]);

    expect(book.asks.map((a) => a.price)).toEqual([103, 104, 105]);
    expect(book.asks.map((a) => a.cumulativeAmount)).toEqual([2, 5, 6]);

    expect(book.pair).toBe('BTC/USD');
    // Egress schema guarantees a valid ISO timestamp.
    expect(() => new Date(book.updatedAt).toISOString()).not.toThrow();
  });
});

function snapshotFrame(
  bids: Array<[number, number]>,
  asks: Array<[number, number]>
): KrakenWebSocketMessage {
  return {
    channel: 'book',
    type: 'snapshot',
    data: [
      {
        symbol: 'BTC/USD',
        bids: bids.map(([price, qty]) => ({ price, qty })),
        asks: asks.map(([price, qty]) => ({ price, qty })),
      },
    ],
  };
}

function updateFrame(
  bids: Array<[number, number]>,
  asks: Array<[number, number]>
): KrakenWebSocketMessage {
  return { ...snapshotFrame(bids, asks), type: 'update' };
}

describe('applyBookFrame', () => {
  it('populates the book from a snapshot frame', () => {
    const state = createBookState();
    const changed = applyBookFrame(
      state,
      snapshotFrame(
        [
          [100, 1],
          [99, 2],
        ],
        [
          [101, 1.5],
          [102, 3],
        ]
      ),
      25
    );

    expect(changed).toBe(true);
    expect(state.bids.size).toBe(2);
    expect(state.asks.size).toBe(2);
  });

  it('merges update frames into the existing book instead of replacing it', () => {
    const state = createBookState();
    applyBookFrame(
      state,
      snapshotFrame(
        [
          [100, 1],
          [99, 2],
          [98, 3],
        ],
        [
          [101, 1],
          [102, 2],
          [103, 3],
        ]
      ),
      25
    );

    // The regression: a single-level update must not collapse the book to one row.
    const changed = applyBookFrame(state, updateFrame([[99, 5]], []), 25);

    expect(changed).toBe(true);
    expect(state.bids.size).toBe(3);
    expect(state.asks.size).toBe(3);
    expect(state.bids.get(99)).toBe(5);
  });

  it('removes a level when an update carries qty 0', () => {
    const state = createBookState();
    applyBookFrame(
      state,
      snapshotFrame(
        [
          [100, 1],
          [99, 2],
        ],
        [[101, 1]]
      ),
      25
    );

    const changed = applyBookFrame(state, updateFrame([[99, 0]], []), 25);

    expect(changed).toBe(true);
    expect(state.bids.has(99)).toBe(false);
    expect(state.bids.size).toBe(1);
  });

  it('replaces the whole book on a new snapshot (reconnect case)', () => {
    const state = createBookState();
    applyBookFrame(state, snapshotFrame([[100, 1]], [[101, 1]]), 25);
    applyBookFrame(state, snapshotFrame([[200, 1]], [[201, 1]]), 25);

    expect([...state.bids.keys()]).toEqual([200]);
    expect([...state.asks.keys()]).toEqual([201]);
  });

  it('trims each side to the best `depth` levels', () => {
    const state = createBookState();
    applyBookFrame(
      state,
      snapshotFrame(
        [
          [100, 1],
          [99, 1],
          [98, 1],
          [97, 1],
        ],
        [
          [101, 1],
          [102, 1],
          [103, 1],
          [104, 1],
        ]
      ),
      2
    );

    // Bids keep the highest prices, asks keep the lowest.
    expect([...state.bids.keys()].sort((a, b) => b - a)).toEqual([100, 99]);
    expect([...state.asks.keys()].sort((a, b) => a - b)).toEqual([101, 102]);
  });

  it('ignores non-book frames (status, heartbeat, subscribe acks)', () => {
    const state = createBookState();
    applyBookFrame(state, snapshotFrame([[100, 1]], [[101, 1]]), 25);

    expect(applyBookFrame(state, { channel: 'heartbeat' }, 25)).toBe(false);
    expect(applyBookFrame(state, { channel: 'status', data: [{}] }, 25)).toBe(false);
    expect(state.bids.size).toBe(1);
  });

  it('reports no change when an update only deletes an absent level', () => {
    const state = createBookState();
    applyBookFrame(state, snapshotFrame([[100, 1]], [[101, 1]]), 25);

    expect(applyBookFrame(state, updateFrame([[55, 0]], []), 25)).toBe(false);
  });
});

describe('bookStateToLadders', () => {
  it('produces ladders that serialize into a sorted, cumulative book', () => {
    const state = createBookState();
    applyBookFrame(
      state,
      snapshotFrame(
        [
          [99, 2],
          [100, 1],
        ],
        [
          [102, 3],
          [101, 1.5],
        ]
      ),
      25
    );

    const { bids, asks } = bookStateToLadders(state);
    const book = serializeOrderBook(bids, asks, 'BTC/USD');

    expect(book.bids.map((b) => b.price)).toEqual([100, 99]);
    expect(book.bids.map((b) => b.cumulativeAmount)).toEqual([1, 3]);
    expect(book.asks.map((a) => a.price)).toEqual([101, 102]);
    expect(book.asks.map((a) => a.cumulativeAmount)).toEqual([1.5, 4.5]);
  });
});

describe('generateMockOrderBook', () => {
  it('builds a 25-level BTC/USD book around 50,000 by default', () => {
    const book = generateMockOrderBook();

    expect(book.pair).toBe('BTC/USD');
    expect(book.bids).toHaveLength(25);
    expect(book.asks).toHaveLength(25);
    expect(book.bids[0]?.price).toBeLessThan(50_000);
    expect(book.asks[0]?.price).toBeGreaterThan(50_000);
  });
});

describe('applyBookFrame with a one-sided frame', () => {
  it('updates bids when the frame carries no asks', () => {
    const state = createBookState();

    expect(
      applyBookFrame(
        state,
        { channel: 'book', type: 'update', data: [{ bids: [{ price: 1, qty: 2 }] }] },
        25
      )
    ).toBe(true);
    expect(bookStateToLadders(state)).toEqual({ bids: [[1, 2]], asks: [] });
  });
});

describe('createKrakenOrderBookWs', () => {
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
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('subscribes to the pair at the requested depth once the socket opens', () => {
    createKrakenOrderBookWs('ETH/USD', () => undefined, 10);
    latestSocket().onopen?.();

    expect(JSON.parse(latestSocket().sent[0] ?? '{}')).toEqual({
      method: 'subscribe',
      params: { channel: 'book', symbol: ['ETH/USD'], depth: 10 },
    });
  });

  it('emits the serialized book after a frame that changes it', () => {
    const updates: unknown[] = [];
    createKrakenOrderBookWs('BTC/USD', (book) => updates.push(book));

    latestSocket().onmessage?.({
      data: JSON.stringify(snapshotFrame([[100, 1]], [[101, 2]])),
    });
    latestSocket().onmessage?.({ data: JSON.stringify({ channel: 'heartbeat' }) });

    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      pair: 'BTC/USD',
      bids: [{ price: 100 }],
      asks: [{ price: 101 }],
    });
  });

  it('keeps running when a frame is not valid JSON', () => {
    const updates: unknown[] = [];
    createKrakenOrderBookWs('BTC/USD', (book) => updates.push(book));

    latestSocket().onmessage?.({ data: 'not json' });

    expect(updates).toEqual([]);
  });

  it('reconnects with backoff after an unexpected close and stops after five tries', () => {
    createKrakenOrderBookWs('BTC/USD', () => undefined);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      latestSocket().onclose?.();
      vi.advanceTimersByTime(15_000);
    }
    expect(FakeWebSocket.instances).toHaveLength(6);

    latestSocket().onclose?.();
    vi.advanceTimersByTime(15_000);
    expect(FakeWebSocket.instances).toHaveLength(6);
  });

  it('restores the feed on the replacement socket', () => {
    const updates: unknown[] = [];
    createKrakenOrderBookWs('ETH/USD', (book) => updates.push(book), 10);
    const first = latestSocket();

    first.onclose?.();
    vi.advanceTimersByTime(15_000);
    const replacement = latestSocket();
    replacement.onopen?.();
    replacement.onmessage?.({
      data: JSON.stringify(snapshotFrame([[100, 1]], [[101, 2]])),
    });

    expect(replacement).not.toBe(first);
    expect(JSON.parse(replacement.sent[0] ?? '{}')).toEqual({
      method: 'subscribe',
      params: { channel: 'book', symbol: ['ETH/USD'], depth: 10 },
    });
    expect(updates).toMatchObject([
      { pair: 'ETH/USD', bids: [{ price: 100 }], asks: [{ price: 101 }] },
    ]);
  });

  it('resets the backoff once a reconnect succeeds', () => {
    createKrakenOrderBookWs('BTC/USD', () => undefined);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      latestSocket().onclose?.();
      vi.advanceTimersByTime(15_000);
    }
    latestSocket().onopen?.();

    latestSocket().onclose?.();
    vi.advanceTimersByTime(2_000);

    expect(FakeWebSocket.instances).toHaveLength(7);
  });

  it('does not reconnect after close() and cancels a pending reconnect', () => {
    const feed = createKrakenOrderBookWs('BTC/USD', () => undefined);
    latestSocket().onclose?.();

    feed.close();
    vi.advanceTimersByTime(15_000);
    latestSocket().onclose?.();
    vi.advanceTimersByTime(15_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(latestSocket().closed).toBe(true);
  });

  it('closes the socket when no reconnect is pending', () => {
    const feed = createKrakenOrderBookWs('BTC/USD', () => undefined);

    feed.close();

    expect(latestSocket().closed).toBe(true);
  });
});
