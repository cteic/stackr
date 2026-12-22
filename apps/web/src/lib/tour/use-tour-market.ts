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

/**
 * A query in error is never live, even if it still holds data from an earlier
 * success: a failed background refetch means that data is no longer being
 * kept current, so the screen shows the labelled sample until a refetch
 * succeeds again.
 */
function currentData<T>(query: { data?: T; isError: boolean }): T | undefined {
  return query.isError ? undefined : query.data;
}

function feedStatus(live: boolean, failed: boolean): TourFeedStatus {
  if (live) return 'live';
  return failed ? 'failed' : 'pending';
}

export function useTourPrices(): { prices: TourPrices; status: TourFeedStatus } {
  const query = usePrices(TOUR_CHAINS, 'eur');
  const data = currentData(query);
  const live = useMemo(() => pricesFromQuotes(data), [data]);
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
  const btcData = currentData(btc);
  const stxData = currentData(stx);
  const history = useMemo(
    () => historyFromPoints(btcData, stxData, tourSampleCount(period)),
    [btcData, stxData, period]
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
  const data = currentData(query);
  const live = useMemo(() => candlesFromPoints(data, CANDLE_MS), [data]);
  return {
    candles: live ?? tourCandles('day', btcMicroEur),
    status: feedStatus(live !== null, query.isError || query.data !== undefined),
  };
}

/** A live book with no update for this long is no longer called live. */
export const STALE_BOOK_MS = 30_000;
/** How often the hook checks whether the live book has gone quiet. */
const STALE_CHECK_MS = 1_000;

/**
 * The live Kraken BTC/EUR book while `enabled`. It uses the same socket and
 * the same give-up timer as the live markets page, but never the random
 * stand-in book that page offers: the tour has its own labelled sample.
 *
 * The book counts as live only while updates keep arriving. No first book
 * within the give-up delay, or no update for {@link STALE_BOOK_MS}, shows the
 * sample instead. The socket stays open, so a later update restores live.
 */
export function useTourBook(enabled: boolean): { book: TourBook | null; status: TourFeedStatus } {
  const [book, setBook] = useState<TourBook | null>(null);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let latest: TourBook | null = null;
    let published = false;
    let updatedAt = 0;
    const flush = () => {
      if (!latest) return;
      setBook(latest);
      setStale(false);
      setFailed(false);
      latest = null;
    };
    const socket = createKrakenOrderBookWs(BOOK_PAIR, (next) => {
      const parsed = bookFromOrderBook(next);
      if (!parsed) return;
      latest = parsed;
      updatedAt = Date.now();
      // The first book shows at once; later ones wait for the timer.
      if (!published) {
        published = true;
        flush();
      }
    });
    const timer = setInterval(flush, BOOK_INTERVAL_MS);
    const staleCheck = setInterval(() => {
      if (published && Date.now() - updatedAt > STALE_BOOK_MS) setStale(true);
    }, STALE_CHECK_MS);
    return () => {
      clearInterval(timer);
      clearInterval(staleCheck);
      socket.close();
      setBook(null);
      setStale(false);
      setFailed(false);
    };
  }, [enabled]);

  const giveUp = useCallback(() => setFailed(true), []);
  useLiveOrderbookFallback(enabled, book !== null, giveUp);

  const fresh = enabled && !stale ? book : null;
  return { book: fresh, status: feedStatus(fresh !== null, failed || stale) };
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
