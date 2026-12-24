import type { Chain, Currency, Price } from '@stackr/models';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SAMPLE_PRICES } from './tour-model';
import {
  STALE_BOOK_MS,
  useTourBook,
  useTourCandles,
  useTourHistory,
  useTourPrices,
  useTourView,
} from './use-tour-market';

const lookup = vi.hoisted(() => {
  const state: {
    data: unknown;
    isError: boolean;
    requests: Array<{ chains: Chain[]; currency: Currency }>;
    history: Record<string, unknown>;
    historyError: boolean;
  } = { data: undefined, isError: false, requests: [], history: {}, historyError: false };
  return state;
});

vi.mock('@stackr/queries', () => ({
  usePrices: (chains: Chain[], currency: Currency) => {
    lookup.requests.push({ chains, currency });
    return { data: lookup.data, isError: lookup.isError };
  },
  usePriceHistory: (chain: Chain) => ({
    data: lookup.history[chain],
    isError: lookup.historyError,
  }),
}));

const sockets = vi.hoisted(() => {
  const opened: Array<{ pair: string; send: (book: unknown) => void; closed: boolean }> = [];
  return { opened };
});

vi.mock('@stackr/services', () => ({
  createKrakenOrderBookWs: (pair: string, onUpdate: (book: unknown) => void) => {
    const socket = { pair, send: onUpdate, closed: false };
    sockets.opened.push(socket);
    return {
      close: () => {
        socket.closed = true;
      },
    };
  },
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sockets.opened.length = 0;
  lookup.data = undefined;
  lookup.isError = false;
  lookup.history = {};
  lookup.historyError = false;
  lookup.requests.length = 0;
});

function price(chain: Chain, fiatPrice: number): Price {
  return {
    chain,
    usdPrice: fiatPrice * 1.08,
    fiatPrice,
    currency: 'eur',
    change24h: 3,
    updatedAt: new Date(0).toISOString(),
  };
}

it('asks for EUR prices of the two tour coins and nothing else', () => {
  renderHook(() => useTourPrices());
  expect(lookup.requests[0]).toEqual({ chains: ['btc', 'stx'], currency: 'eur' });
});

it('shows the sample while the lookup is pending', () => {
  const { result } = renderHook(() => useTourPrices());
  expect(result.current).toEqual({ prices: SAMPLE_PRICES, status: 'pending' });
});

it('uses the live quote once it arrives, and every figure follows it', () => {
  lookup.data = [price('btc', 90_000), price('stx', 0.5)];
  const { result } = renderHook(() => useTourView());
  expect(result.current.priceStatus).toBe('live');
  expect(result.current.prices.btcMicroEur).toBe(90_000_000_000);
  expect(result.current.total).toBe('€137,500');
  expect(result.current.holdings[1]?.changePercent).toBe(3);
});

it('falls back to the sample, marked as failed, when the lookup fails', () => {
  lookup.isError = true;
  const { result } = renderHook(() => useTourView());
  expect(result.current.priceStatus).toBe('failed');
  expect(result.current.total).toBe('€136,200');
});

it('treats an answer with a zero price as a failed lookup, not a live one', () => {
  lookup.data = [price('btc', 0), price('stx', 0.5)];
  const { result } = renderHook(() => useTourPrices());
  expect(result.current).toEqual({ prices: SAMPLE_PRICES, status: 'failed' });
});

it('shows the sample instead of crashing when a quote is absurd', () => {
  lookup.data = [price('btc', 1e305), price('stx', 0.5)];
  const { result } = renderHook(() => useTourView());
  expect(result.current.priceStatus).toBe('failed');
  expect(result.current.total).toBe('€136,200');
});

function liveBook(bid: number) {
  return {
    bids: [{ price: bid, amount: 1, cumulativeAmount: 1 }],
    asks: [{ price: bid + 10, amount: 1, cumulativeAmount: 1 }],
    pair: 'BTC/EUR',
  };
}

it('opens no socket when the book is not wanted', () => {
  renderHook(() => useTourBook(false));
  expect(sockets.opened).toHaveLength(0);
});

it('opens one BTC/EUR socket per mount and closes it on unmount', () => {
  const { rerender, unmount } = renderHook(() => useTourBook(true));
  rerender();
  rerender();
  expect(sockets.opened).toHaveLength(1);
  expect(sockets.opened[0]?.pair).toBe('BTC/EUR');
  expect(sockets.opened[0]?.closed).toBe(false);
  unmount();
  expect(sockets.opened[0]?.closed).toBe(true);
});

it('closes the socket when the book stops being wanted', () => {
  const { rerender } = renderHook(({ on }) => useTourBook(on), { initialProps: { on: true } });
  rerender({ on: false });
  expect(sockets.opened[0]?.closed).toBe(true);
  expect(sockets.opened).toHaveLength(1);
});

it('stops calling a quiet book live, and a later update restores it', () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useTourBook(true));
  const socket = sockets.opened[0];
  act(() => socket?.send(liveBook(90_000)));
  expect(result.current.status).toBe('live');
  expect(result.current.book?.bestBidCents).toBe(9_000_000);

  act(() => {
    vi.advanceTimersByTime(STALE_BOOK_MS + 2_000);
  });
  expect(result.current.status).toBe('failed');
  expect(result.current.book).toBeNull();

  act(() => {
    socket?.send(liveBook(91_000));
    vi.advanceTimersByTime(1_000);
  });
  expect(result.current.status).toBe('live');
  expect(result.current.book?.bestBidCents).toBe(9_100_000);
});

it('keeps a book that updates within the window live', () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useTourBook(true));
  const socket = sockets.opened[0];
  act(() => socket?.send(liveBook(90_000)));
  for (let step = 0; step < 4; step += 1) {
    act(() => {
      vi.advanceTimersByTime(STALE_BOOK_MS / 2);
      socket?.send(liveBook(90_000 + step));
    });
  }
  expect(result.current.status).toBe('live');
});

function points(last: number) {
  return Array.from({ length: 13 }, (_, step) => ({
    timestamp: step * 5 * 60_000,
    price: last * (0.99 + step / 1200),
  }));
}

it('drops live prices when a background refetch fails, and restores them on success', () => {
  lookup.data = [price('btc', 90_000), price('stx', 0.5)];
  const { result, rerender } = renderHook(() => useTourPrices());
  expect(result.current.status).toBe('live');

  // A failed refetch keeps the old data in the query, with isError set.
  lookup.isError = true;
  rerender();
  expect(result.current).toEqual({ prices: SAMPLE_PRICES, status: 'failed' });

  lookup.isError = false;
  rerender();
  expect(result.current.status).toBe('live');
});

it('drops live history and candles when a background refetch fails', () => {
  lookup.history = { btc: points(90_000), stx: points(0.5) };
  const history = renderHook(() => useTourHistory('day', true));
  const candles = renderHook(() => useTourCandles(90_000_000_000));
  expect(history.result.current.status).toBe('live');
  expect(candles.result.current.status).toBe('live');

  lookup.historyError = true;
  history.rerender();
  candles.rerender();
  expect(history.result.current).toEqual({ history: null, status: 'failed' });
  expect(candles.result.current.status).toBe('failed');
  expect(candles.result.current.candles.at(-1)?.close).toBeCloseTo(90_000, 6);
});

it('keeps a live price but shows no change when the source sent none', () => {
  lookup.data = [
    { ...price('btc', 90_000), change24h: 0, change24hMissing: true },
    price('stx', 0.5),
  ];
  const { result } = renderHook(() => useTourView());
  expect(result.current.priceStatus).toBe('live');
  expect(result.current.total).toBe('€137,500');
  expect(result.current.holdings.map((holding) => holding.changePercent)).toEqual([null, 3]);
});
