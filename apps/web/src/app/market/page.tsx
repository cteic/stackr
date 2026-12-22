'use client';

import { AlternateChart, ChartViewSwitch } from '@/components/chart-view-switch';
import { Header } from '@/components/header';
import { MarketChartGrid } from '@/components/market-chart-grid';
import { MarketList } from '@/components/market-list';
import {
  appendLiveTicks,
  assetId,
  buildAssetOptions,
  canAppendLiveTicks,
  CHART_RANGES,
  cryptoPair,
  findAsset,
  getMarketChangeClass,
  isRangeAllowed,
  toDataPoints,
} from '@/lib/chart-assets';
import { availableChartViews, resolveChartView, type ChartView } from '@/lib/chart-views';
import {
  generateSyntheticHistoryForPrice,
  generateSyntheticPriceHistory,
} from '@/lib/demo-portfolio';
import { holdingsAtom } from '@/lib/holdings-store';
import { currencyAtom } from '@/lib/settings-store';
import { useLiveOrderbookFallback } from '@/lib/use-live-orderbook-fallback';
import { useSyntheticPriceSeeds } from '@/lib/use-synthetic-price-seeds';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import { calculatePriceStudies, type PriceStudySelection } from '@stackr/charts/core';
import type { Chain } from '@stackr/models';
import { useLiveTicks, useOrderbook, usePriceHistory, useStockPriceHistory } from '@stackr/queries';
import { formatChange, formatFiat } from '@stackr/services';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@stackr/ui';
import { useAtomValue } from 'jotai';
import { useCallback, useEffect, useMemo, useState } from 'react';

export default function MarketsPage() {
  const wallets = useAtomValue(walletsAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const holdings = useAtomValue(holdingsAtom);
  const currency = useAtomValue(currencyAtom);

  const options = useMemo(() => {
    const walletChains = wallets.map((w) => w.chain);
    const connectedChains = Object.keys(connectedAddresses) as Chain[];
    const stockSymbols = holdings
      .filter((h): h is Extract<typeof h, { type: 'stock' }> => h.type === 'stock')
      .map((h) => h.symbol);
    return buildAssetOptions({
      walletChains,
      connectedChains,
      stockSymbols,
      includeFeaturedFunds: true,
    });
  }, [wallets, connectedAddresses, holdings]);

  const [selectedId, setSelectedId] = useState('');
  const [rangeDays, setRangeDays] = useState(7);
  const [mode, setMode] = useState<'mock' | 'live'>('live');
  // Invented prices are only ever shown on request, never by the book fallback.
  const [syntheticPrices, setSyntheticPrices] = useState(false);
  const [requestedView, setRequestedView] = useState<ChartView>('price');
  const [selection, setSelection] = useState<PriceStudySelection>({
    bollinger: false,
    ema: false,
    rsi: false,
  });

  function toggleStudy(study: keyof PriceStudySelection) {
    setSelection((previous) => ({ ...previous, [study]: !previous[study] }));
  }

  const selected = findAsset(options, selectedId) ?? options[0];
  const range = CHART_RANGES.find((r) => r.days === rangeDays) ?? CHART_RANGES[1];
  // A view the new asset does not support falls back to the price line.
  const view = resolveChartView(requestedView, selected);

  // Stocks are daily-only — fall back off 24H whenever a stock becomes active.
  useEffect(() => {
    if (selected && !isRangeAllowed(selected, range)) {
      setRangeDays(7);
    }
  }, [selected, range]);

  // A new asset starts live: a synthetic choice made for one asset must not
  // carry over, least of all to an asset with no feed and no toggle.
  const selectedKey = selected ? assetId(selected) : '';
  useEffect(() => {
    setMode('live');
    setSyntheticPrices(false);
  }, [selectedKey]);

  const cryptoChain = selected?.kind === 'crypto' ? selected.chain : undefined;
  const tokenizedAsset = selected?.kind === 'tokenized' ? selected : undefined;
  const stockSymbol =
    selected?.kind === 'stock'
      ? selected.symbol
      : selected?.kind === 'tokenized'
        ? selected.symbol
        : undefined;
  const isCrypto = cryptoChain !== undefined;
  const isTokenized = tokenizedAsset !== undefined;
  // A symbol outside the curated Kraken list has no known pair or price, so it
  // gets no order book rather than one built around a made-up mid price.
  const noLiveFeed = isTokenized && !tokenizedAsset.liveFeed;
  const hasKrakenFeed = isCrypto || (isTokenized && !noLiveFeed);
  // The order book and depth chart always quote USD (Kraken */USD pairs), so an
  // invented chart is drawn in USD too: all three synthetic views share a unit.
  const quoteCurrency = isCrypto && !syntheticPrices ? currency : 'usd';

  // Kraken quotes both native crypto pairs and tokenized xStocks (e.g. VTx/USD).
  // Traditional stocks keep the price chart alone and render no order book.
  // Mock mode prices every crypto view (chart, book, depth) from one seeded
  // synthetic price, the same one the demo portfolio uses.
  const syntheticSeeds = useSyntheticPriceSeeds(cryptoChain ? [cryptoChain] : []);
  const krakenTarget =
    isTokenized && tokenizedAsset.midPrice !== null
      ? { pair: tokenizedAsset.wsPair, midPrice: tokenizedAsset.midPrice }
      : cryptoPair(cryptoChain ?? 'btc', syntheticSeeds);
  const { pair, midPrice } = krakenTarget;
  const bookMode = hasKrakenFeed ? mode : 'mock';
  const liveEnabled = hasKrakenFeed && mode === 'live';

  const { orderbook } = useOrderbook({ pair, mode: bookMode, midPrice });
  const ticks = useLiveTicks(pair, liveEnabled && canAppendLiveTicks(quoteCurrency));

  // Live by default, but never a dead screen: an empty live book past the
  // fallback delay drops the book to mock (the toggle stays for retrying).
  const fallBackToMock = useCallback(() => setMode('mock'), []);

  function showSynthetic(synthetic: boolean) {
    setMode(synthetic ? 'mock' : 'live');
    setSyntheticPrices(synthetic);
  }

  useLiveOrderbookFallback(liveEnabled, orderbook !== null, fallBackToMock);

  const cryptoQuery = usePriceHistory(cryptoChain ?? 'btc', rangeDays, currency, {
    enabled: isCrypto && !syntheticPrices,
  });
  const stockQuery = useStockPriceHistory(
    isTokenized && syntheticPrices && !noLiveFeed ? '' : (stockSymbol ?? ''),
    rangeDays
  );

  const syntheticHistory = useMemo(() => {
    if (!syntheticPrices) return undefined;
    if (isCrypto) {
      return generateSyntheticPriceHistory(
        cryptoChain,
        rangeDays,
        quoteCurrency,
        Date.now(),
        syntheticSeeds
      );
    }
    if (isTokenized && tokenizedAsset.liveFeed && tokenizedAsset.midPrice !== null) {
      return generateSyntheticHistoryForPrice(
        tokenizedAsset.midPrice,
        rangeDays,
        tokenizedAsset.symbol.charCodeAt(0)
      );
    }
    return undefined;
  }, [
    syntheticPrices,
    isCrypto,
    cryptoChain,
    isTokenized,
    tokenizedAsset,
    rangeDays,
    quoteCurrency,
    syntheticSeeds,
  ]);

  const activeQuery = isCrypto ? cryptoQuery : stockQuery;
  const rawHistory = syntheticHistory ?? activeQuery.data;
  const polledPoints = useMemo(() => (rawHistory ? toDataPoints(rawHistory) : []), [rawHistory]);
  // Polled/OHLC owns the history; Kraken WS supplies the live tail appended here.
  const points = useMemo(() => appendLiveTicks(polledPoints, ticks), [polledPoints, ticks]);
  const studies = useMemo(
    () => calculatePriceStudies(polledPoints, selection),
    [polledPoints, selection]
  );

  const last = points[points.length - 1]?.y;
  const first = points[0]?.y;
  const changePct = points.length > 1 && first && last ? ((last - first) / first) * 100 : undefined;

  const cryptoOptions = options.filter((option) => option.kind === 'crypto');
  const tokenizedOptions = options.filter((option) => option.kind === 'tokenized');
  const stockOptions = options.filter((option) => option.kind === 'stock');

  return (
    <>
      <Header />
      <main
        data-market-terminal
        className="page-shell xl:flex xl:min-h-[34rem] xl:max-w-none xl:flex-1 xl:flex-col xl:gap-1.5 xl:p-1.5"
      >
        <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 xl:mb-0 xl:rounded-lg xl:border xl:bg-card xl:px-3 xl:py-2">
          <h1 className="text-2xl font-bold xl:text-base">Markets</h1>
          <Select
            value={selected ? assetId(selected) : ''}
            onValueChange={(value) => setSelectedId(value)}
          >
            <SelectTrigger className="h-10 w-auto gap-2 text-sm font-semibold" aria-label="Asset">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectLabel>Crypto</SelectLabel>
                {cryptoOptions.map((option) => (
                  <SelectItem key={assetId(option)} value={assetId(option)}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
              {tokenizedOptions.length > 0 && (
                <SelectGroup>
                  <SelectLabel>ETFs &amp; Funds (Kraken)</SelectLabel>
                  {tokenizedOptions.map((option) => (
                    <SelectItem key={assetId(option)} value={assetId(option)}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {stockOptions.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Stocks</SelectLabel>
                  {stockOptions.map((option) => (
                    <SelectItem key={assetId(option)} value={assetId(option)}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          {last !== undefined && (
            <dl className="flex items-baseline gap-2">
              <dt className="sr-only">Last price</dt>
              <dd data-testid="last-price" className="font-mono text-lg font-semibold">
                {formatFiat(last, quoteCurrency)}
              </dd>
              {changePct !== undefined && (
                <>
                  <dt className="sr-only">Change over {range.label}</dt>
                  <dd className={`font-mono text-xs ${getMarketChangeClass(changePct)}`}>
                    {formatChange(changePct)}
                  </dd>
                  <dd aria-hidden="true" className="text-xs text-muted-foreground">
                    {range.label}
                  </dd>
                </>
              )}
            </dl>
          )}
          <div className="flex flex-wrap items-center gap-2 xl:ml-auto">
            <div
              role="group"
              aria-label="Time range"
              className={`flex flex-wrap items-center gap-2 ${view === 'price' ? '' : 'hidden'}`}
            >
              {CHART_RANGES.map((r) => {
                const allowed = selected ? isRangeAllowed(selected, r) : true;
                const active = r.days === rangeDays;
                return (
                  <button
                    key={r.label}
                    onClick={() => setRangeDays(r.days)}
                    disabled={!allowed}
                    className={`rounded-md border px-3 py-1.5 text-xs transition-colors ${
                      active
                        ? 'border-primary/30 bg-primary/15 text-primary'
                        : 'border-input bg-secondary text-muted-foreground hover:text-foreground'
                    } ${allowed ? 'cursor-pointer' : 'cursor-not-allowed opacity-40'}`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
            {hasKrakenFeed && (
              <button
                onClick={() => showSynthetic(mode === 'live')}
                className={`cursor-pointer rounded-md border px-3 py-1.5 text-xs transition-colors ${
                  mode === 'live'
                    ? 'border-success/30 bg-success/15 text-success'
                    : 'border-input bg-secondary text-muted-foreground'
                }`}
              >
                {mode === 'live' ? 'Live' : 'Mock'}
              </button>
            )}
          </div>
        </div>

        <MarketChartGrid
          isCrypto={hasKrakenFeed}
          assetLabel={selected?.label}
          pair={pair}
          orderbook={orderbook}
          syntheticChart={syntheticHistory !== undefined}
          syntheticBook={hasKrakenFeed && bookMode === 'mock'}
          noLiveFeed={noLiveFeed}
          selection={selection}
          onToggle={toggleStudy}
          marketList={
            <MarketList
              options={options}
              selectedId={selectedKey}
              currency={currency}
              onSelect={setSelectedId}
            />
          }
          viewSwitch={
            <ChartViewSwitch
              views={availableChartViews(selected)}
              view={view}
              onChange={setRequestedView}
            />
          }
          alternateChart={
            view === 'price' ? undefined : (
              <AlternateChart
                view={view}
                chain={cryptoChain}
                tokenizedSymbol={tokenizedAsset?.symbol}
              />
            )
          }
          chart={{
            isLoading: syntheticHistory ? false : activeQuery.isLoading,
            isError: syntheticHistory ? false : activeQuery.isError,
            onRetry: () => {
              void activeQuery.refetch();
            },
            onUseSynthetic:
              hasKrakenFeed && !syntheticPrices ? () => showSynthetic(true) : undefined,
            points,
            studies,
            currency: quoteCurrency,
            rangeDays,
          }}
        />
      </main>
    </>
  );
}
