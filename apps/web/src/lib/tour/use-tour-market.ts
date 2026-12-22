'use client';

import { useLiveOrderbookFallback } from '@/lib/use-live-orderbook-fallback';
import type { Chain } from '@stackr/models';
import { usePriceHistory, usePrices } from '@stackr/queries';
import { createKrakenOrderBookWs } from '@stackr/services';
import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  bookFromOrderBook,
  candlesFromPoints,
  historyFromPoints,
  pricesFromQuotes,
} from './tour-market';
import {
  deriveTour,
  SAMPLE_PRICES,
  tourCandles,
  tourSampleCount,
  type TourBook,
  type TourCandle,
  type TourFeedStatus,
  type TourPeriod,
  type TourPriceHistory,
  type TourPrices,
  type TourView,
} from './tour-model';
import { tourStateAtom } from './tour-store';

/**
 * The tour's public market data. Each hook asks a public market source for
 * prices only: the request names a coin or a trading pair and never a wallet
 * or an address. Until an answer arrives, and whenever one fails, the hook
 * returns the sample, so the server render and the first client render match.
 */

const TOUR_CHAINS: Chain[] = ['btc', 'stx'];
const PERIOD_DAYS: Record<TourPeriod, number> = { day: 1, week: 7, month: 30 };
const BOOK_PAIR = 'BTC/EUR';
/** Publish the live book at most this often, so the figures stay readable. */
const BOOK_INTERVAL_MS = 500;
const CANDLE_MS = 30 * 60 * 1000;

function feedStatus(live: boolean, failed: boolean): TourFeedStatus {
  if (live) return 'live';
  return failed ? 'failed' : 'pending';
}

export function useTourPrices(): { prices: TourPrices; status: TourFeedStatus } {
  const query = usePrices(TOUR_CHAINS, 'eur');
  const live = useMemo(() => pricesFromQuotes(query.data), [query.data]);
  return {
    prices: live ?? SAMPLE_PRICES,
    status: feedStatus(live !== null, query.isError || query.data !== undefined),
  };
}

export function useTourHistory(
  period: TourPeriod,
  enabled: boolean
): {
  history: TourPriceHistory | null;
  status: TourFeedStatus;
} {
  const days = PERIOD_DAYS[period];
  const btc = usePriceHistory('btc', days, 'eur', { enabled });
  const stx = usePriceHistory('stx', days, 'eur', { enabled });
  const history = useMemo(
    () => historyFromPoints(btc.data, stx.data, tourSampleCount(period)),
    [btc.data, stx.data, period]
  );
  const settled = btc.isError || stx.isError || (btc.data !== undefined && stx.data !== undefined);
  return { history, status: feedStatus(history !== null, settled) };
}

/** Real 30-minute BTC/EUR candles for the last day, or the sample shape at the price in use. */
export function useTourCandles(btcMicroEur: number): {
  candles: TourCandle[];
  status: TourFeedStatus;
} {
  const query = usePriceHistory('btc', PERIOD_DAYS.day, 'eur');
  const live = useMemo(() => candlesFromPoints(query.data, CANDLE_MS), [query.data]);
  return {
    candles: live ?? tourCandles('day', btcMicroEur),
    status: feedStatus(live !== null, query.isError || query.data !== undefined),
  };
}

/**
 * The live Kraken BTC/EUR book while `enabled`. It uses the same socket and
 * the same give-up timer as the live markets page, but never the random
 * stand-in book that page offers: the tour has its own labelled sample.
 */
export function useTourBook(enabled: boolean): { book: TourBook | null; status: TourFeedStatus } {
  const [book, setBook] = useState<TourBook | null>(null);
  const [failed, setFailed] = useState(false);
  const active = enabled && !failed;

  useEffect(() => {
    if (!active) return;
    let latest: TourBook | null = null;
    let published = false;
    const flush = () => {
      if (latest) setBook(latest);
      latest = null;
    };
    const socket = createKrakenOrderBookWs(BOOK_PAIR, (next) => {
      const parsed = bookFromOrderBook(next);
      if (!parsed) return;
      latest = parsed;
      // The first book shows at once; later ones wait for the timer.
      if (!published) {
        published = true;
        flush();
      }
    });
    const timer = setInterval(flush, BOOK_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      socket.close();
      setBook(null);
    };
  }, [active]);

  const giveUp = useCallback(() => setFailed(true), []);
  useLiveOrderbookFallback(active, book !== null, giveUp);

  return { book: enabled ? book : null, status: feedStatus(book !== null, failed) };
}

export interface TourViewOptions {
  /** Open the live order book, for screens that show it or answer from it. */
  book?: boolean;
  /** Read the price history behind the portfolio chart. */
  history?: boolean;
}

/** The tour view at live market data where it has arrived, and the sample elsewhere. */
export function useTourView({
  book: wantBook = false,
  history: wantHistory = false,
}: TourViewOptions = {}): TourView & {
  priceStatus: TourFeedStatus;
  historyStatus: TourFeedStatus;
  bookStatus: TourFeedStatus;
} {
  const state = useAtomValue(tourStateAtom);
  const { prices, status: priceStatus } = useTourPrices();
  const { history: liveHistory, status: historyStatus } = useTourHistory(state.period, wantHistory);
  const { book, status: bookStatus } = useTourBook(wantBook);
  // Real history only pairs with real prices: the chart ends on the total, and
  // a real path ending on a sample price would draw a jump that never happened.
  const history = priceStatus === 'live' ? liveHistory : null;
  const view = useMemo(
    () => deriveTour(state, { prices, history, book }),
    [state, prices, history, book]
  );
  return { ...view, priceStatus, historyStatus, bookStatus };
}
