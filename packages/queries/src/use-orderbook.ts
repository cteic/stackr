'use client';

import type { OrderBook } from '@stackr/models';
import { createKrakenOrderBookWs, generateMockOrderBook } from '@stackr/services';
import { useCallback, useEffect, useRef, useState } from 'react';

interface UseOrderbookOptions {
  pair: string;
  mode?: 'mock' | 'live';
  mockInterval?: number;
  midPrice?: number;
  /** Minimum gap between live renders, in ms. The socket can send many updates a second. */
  liveInterval?: number;
}

interface BookSnapshot {
  mode: 'mock' | 'live';
  book: OrderBook;
}

export function useOrderbook({
  pair,
  mode = 'mock',
  mockInterval = 500,
  midPrice = 50000,
  liveInterval = 250,
}: UseOrderbookOptions) {
  const [snapshot, setSnapshot] = useState<BookSnapshot | null>(null);
  const wsRef = useRef<{ close: () => void } | null>(null);

  const startMock = useCallback(() => {
    const update = () => {
      // Add slight price variation
      const variation = midPrice * (0.998 + Math.random() * 0.004);
      setSnapshot({ mode: 'mock', book: generateMockOrderBook(variation, 25, pair) });
    };
    update();
    const interval = setInterval(update, mockInterval);
    return () => clearInterval(interval);
  }, [pair, mockInterval, midPrice]);

  const startLive = useCallback(() => {
    // Keep only the newest book and publish it on a timer, so a burst of
    // socket messages costs one render and the book stays readable.
    let latest: OrderBook | null = null;
    let published = false;
    const flush = () => {
      if (latest) {
        setSnapshot({ mode: 'live', book: latest });
        latest = null;
      }
    };
    const ws = createKrakenOrderBookWs(pair, (book) => {
      latest = book;
      // The first book publishes at once so the page never waits on the timer.
      if (!published) {
        published = true;
        flush();
      }
    });
    wsRef.current = ws;
    const timer = setInterval(flush, liveInterval);
    return () => {
      clearInterval(timer);
      ws.close();
    };
  }, [pair, liveInterval]);

  useEffect(() => {
    const cleanup = mode === 'live' ? startLive() : startMock();
    return cleanup;
  }, [mode, startLive, startMock]);

  const orderbook = snapshot?.mode === mode && snapshot.book.pair === pair ? snapshot.book : null;
  return { orderbook };
}
