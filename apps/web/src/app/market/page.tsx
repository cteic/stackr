'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DepthChart, PriceChart } from '@stackr/charts/react';
import {
  calculatePriceStudies,
  type DataPoint,
  type PriceStudies,
  type PriceStudySelection,
} from '@stackr/charts/core';
import { useLiveTicks, useOrderbook, usePriceHistory, useStockPriceHistory } from '@stackr/queries';
import { formatChange, formatFiat } from '@stackr/services';
import type { Chain, Currency } from '@stackr/models';
import {
  Button,
  Callout,
  Card,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '@stackr/ui';
import { Header } from '@/components/header';
import { Orderbook } from '@/components/orderbook';
import { useAtomValue } from 'jotai';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import { holdingsAtom } from '@/lib/holdings-store';
import { currencyAtom } from '@/lib/settings-store';
import { useLiveOrderbookFallback } from '@/lib/use-live-orderbook-fallback';
import {
  CHART_RANGES,
  appendLiveTicks,
  assetId,
  buildAssetOptions,
  canAppendLiveTicks,
  cryptoPair,
  findAsset,
  formatAxisTime,
  isRangeAllowed,
  toDataPoints,
} from '@/lib/chart-assets';

interface ChartBodyProps {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
  points: DataPoint[];
  studies: PriceStudies;
  currency: Currency;
  rangeDays: number;
}

function ChartBody({
  isLoading,
  isError,
  onRetry,
  points,
  studies,
  currency,
  rangeDays,
}: ChartBodyProps) {
  if (isLoading) {
    return <Skeleton width="100%" height={360} />;
  }
  if (isError) {
    return (
      <div className="flex h-[360px] flex-col items-center justify-center gap-3 px-4">
        <Callout variant="error" className="w-full">
          Couldn&apos;t load price history — the data source failed to respond.
        </Callout>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }
  if (points.length < 2) {
    return (
      <div className="flex h-[360px] items-center justify-center text-sm text-muted-foreground">
        No price data available.
      </div>
    );
  }
  return (
    <PriceChart
      data={points}
      studies={studies}
      height={360}
      formatValue={value => formatFiat(value, currency)}
      formatTime={ms => formatAxisTime(ms, rangeDays)}
    />
  );
}

interface StudyControlsProps {
  selection: PriceStudySelection;
  studies: PriceStudies;
  showHistoryHint: boolean;
  onToggle: (study: keyof PriceStudySelection) => void;
}

const STUDIES: { key: keyof PriceStudySelection; label: string }[] = [
  { key: 'bollinger', label: 'Bollinger Bands' },
  { key: 'ema', label: 'EMA 20' },
  { key: 'rsi', label: 'RSI 14' },
];

function StudyControls({ selection, studies, showHistoryHint, onToggle }: StudyControlsProps) {
  const needsHistory =
    showHistoryHint && STUDIES.some(({ key }) => selection[key] && (studies[key]?.length ?? 0) < 2);
  return (
    <div className="mb-3 space-y-2">
      <div role="group" aria-label="Chart indicators" className="flex flex-wrap gap-2">
        {STUDIES.map(({ key, label }) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant={selection[key] ? 'primary' : 'outline'}
            aria-pressed={selection[key]}
            onClick={() => onToggle(key)}
          >
            {label}
          </Button>
        ))}
      </div>
      {needsHistory && (
        <p role="status" className="text-xs text-muted-foreground">
          Some indicators need more price history. Try a longer range.
        </p>
      )}
    </div>
  );
}

export default function MarketsPage() {
  const wallets = useAtomValue(walletsAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const holdings = useAtomValue(holdingsAtom);
  const currency = useAtomValue(currencyAtom);

  const options = useMemo(() => {
    const walletChains = wallets.map(w => w.chain);
    const connectedChains = Object.keys(connectedAddresses) as Chain[];
    const stockSymbols = holdings
      .filter((h): h is Extract<typeof h, { type: 'stock' }> => h.type === 'stock')
      .map(h => h.symbol);
    return buildAssetOptions({ walletChains, connectedChains, stockSymbols });
  }, [wallets, connectedAddresses, holdings]);

  const [selectedId, setSelectedId] = useState('');
  const [rangeDays, setRangeDays] = useState(7);
  const [mode, setMode] = useState<'mock' | 'live'>('live');
  const [selection, setSelection] = useState<PriceStudySelection>({
    bollinger: false,
    ema: false,
    rsi: false,
  });

  function toggleStudy(study: keyof PriceStudySelection) {
    setSelection(previous => ({ ...previous, [study]: !previous[study] }));
  }

  const selected = findAsset(options, selectedId) ?? options[0];
  const range = CHART_RANGES.find(r => r.days === rangeDays) ?? CHART_RANGES[1];

  // Stocks are daily-only — fall back off 24H whenever a stock becomes active.
  useEffect(() => {
    if (selected && !isRangeAllowed(selected, range)) {
      setRangeDays(7);
    }
  }, [selected, range]);

  const cryptoChain = selected?.kind === 'crypto' ? selected.chain : undefined;
  const stockSymbol = selected?.kind === 'stock' ? selected.symbol : undefined;
  const isStock = stockSymbol !== undefined;
  const isCrypto = cryptoChain !== undefined;
  const quoteCurrency = isStock ? 'usd' : currency;

  // Kraken only quotes the crypto pairs; stocks keep the chart but get no book
  // and no live tail. The book pair falls back to BTC for stocks so the hooks
  // stay unconditional, but it is forced to mock and never rendered for them.
  const { pair, midPrice } = cryptoPair(cryptoChain ?? 'btc');
  const bookMode = isCrypto ? mode : 'mock';
  const liveEnabled = isCrypto && mode === 'live';

  const { orderbook } = useOrderbook({ pair, mode: bookMode, midPrice });
  const ticks = useLiveTicks(pair, liveEnabled && canAppendLiveTicks(currency));

  // Live by default, but never a dead screen: an empty live book past the
  // fallback delay drops the page to mock (the toggle stays for retrying).
  const fallBackToMock = useCallback(() => setMode('mock'), []);
  useLiveOrderbookFallback(liveEnabled, orderbook !== null, fallBackToMock);

  const cryptoQuery = usePriceHistory(cryptoChain ?? 'btc', rangeDays, currency, {
    enabled: isCrypto,
  });
  const stockQuery = useStockPriceHistory(stockSymbol ?? '', rangeDays);

  const activeQuery = isStock ? stockQuery : cryptoQuery;
  const polledPoints = useMemo(
    () => (activeQuery.data ? toDataPoints(activeQuery.data) : []),
    [activeQuery.data],
  );
  // CoinGecko owns the history; Kraken supplies the live tail appended here.
  const points = useMemo(() => appendLiveTicks(polledPoints, ticks), [polledPoints, ticks]);
  const studies = useMemo(
    () => calculatePriceStudies(polledPoints, selection),
    [polledPoints, selection],
  );

  const last = points[points.length - 1]?.y;
  const first = points[0]?.y;
  const changePct = first && last ? ((last - first) / first) * 100 : undefined;

  const cryptoOptions = options.filter(option => option.kind === 'crypto');
  const stockOptions = options.filter(option => option.kind === 'stock');

  return (
    <>
      <Header />
      <main className="w-full mx-auto max-w-6xl px-4 py-6">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold">Markets</h1>
          <div className="flex items-center gap-2">
            <Select
              value={selected ? assetId(selected) : ''}
              onValueChange={value => setSelectedId(value)}
            >
              <SelectTrigger className="h-10 w-auto gap-2 text-sm font-semibold" aria-label="Asset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Crypto</SelectLabel>
                  {cryptoOptions.map(option => (
                    <SelectItem key={assetId(option)} value={assetId(option)}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
                {stockOptions.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Stocks</SelectLabel>
                    {stockOptions.map(option => (
                      <SelectItem key={assetId(option)} value={assetId(option)}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {isCrypto && (
              <button
                onClick={() => setMode(m => (m === 'mock' ? 'live' : 'mock'))}
                className={`cursor-pointer rounded-md border px-3 py-2 text-xs transition-colors ${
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

        <div className="mb-4 flex flex-wrap items-center gap-2">
          {CHART_RANGES.map(r => {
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

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          <div
            className={`flex min-w-0 flex-col gap-4 ${isCrypto ? 'lg:col-span-2' : 'lg:col-span-3'}`}
          >
            <Card className="p-4">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <div className="text-sm font-semibold">{selected?.label ?? '—'}</div>
                {last !== undefined && (
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-lg font-semibold">
                      {formatFiat(last, quoteCurrency)}
                    </span>
                    {changePct !== undefined && (
                      <span
                        className={`font-mono text-xs ${changePct >= 0 ? 'text-success' : 'text-destructive'}`}
                      >
                        {formatChange(changePct)}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div data-testid="price-chart" className="w-full">
                <StudyControls
                  selection={selection}
                  studies={studies}
                  onToggle={toggleStudy}
                  showHistoryHint={!activeQuery.isLoading && !activeQuery.isError}
                />
                <ChartBody
                  isLoading={activeQuery.isLoading}
                  isError={activeQuery.isError}
                  onRetry={() => activeQuery.refetch()}
                  points={points}
                  studies={studies}
                  currency={quoteCurrency}
                  rangeDays={rangeDays}
                />
              </div>
            </Card>

            {isCrypto && (
              <Card className="p-4" role="region" aria-labelledby="depth-chart-title">
                <h2 id="depth-chart-title" className="mb-3 text-sm font-semibold">
                  Depth Chart — {selected?.label}
                </h2>
                {orderbook ? (
                  <DepthChart
                    key={pair}
                    bids={orderbook.bids}
                    asks={orderbook.asks}
                    dimensions={{ height: 260 }}
                  />
                ) : (
                  <Skeleton width="100%" height={260} />
                )}
              </Card>
            )}
          </div>

          {isCrypto && (
            <div className="min-w-0">
              {orderbook ? (
                <Orderbook orderbook={orderbook} />
              ) : (
                <Card className="p-4">
                  <div className="mb-3 text-sm font-semibold">Order Book — {pair}</div>
                  <Skeleton width="100%" height={340} />
                </Card>
              )}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
