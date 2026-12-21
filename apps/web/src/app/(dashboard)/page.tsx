'use client';

import { DemoNotice } from '@/components/demo-notice';
import { FirstRunHero } from '@/components/first-run-hero';
import { Header } from '@/components/header';
import { PortfolioSummary } from '@/components/portfolio-summary';
import { WalletCard } from '@/components/wallet-card';
import { WidgetErrorBoundary } from '@/components/widget-error-boundary';
import {
  buildCollectibleAddresses,
  hasCollectibleAddresses,
  NFT_SUPPORTED_CHAINS,
} from '@/lib/collectible-addresses';
import {
  buildConnectedWallets,
  connectedAddressKeys,
  isConnectedWallet,
} from '@/lib/connected-wallets';
import {
  getDemoBalance,
  getDemoGoldPrice,
  getDemoPrices,
  getDemoSparkline,
  isDemoWallet,
} from '@/lib/demo-portfolio';
import { useGoldPrice } from '@/lib/gold-price-queries';
import { demoHoldingIdsAtom, holdingsAtom, onlyDemoGoldAtom } from '@/lib/holdings-store';
import { maskFiat } from '@/lib/mask-fiat';
import {
  aggregateCryptoPositions,
  sumAssetValue,
  sumGoldValue,
  type CryptoPosition,
} from '@/lib/portfolio-aggregation';
import { btcUnitAtom, currencyAtom, hideBalanceAtom } from '@/lib/settings-store';
import { clearStoredPortfolioHint } from '@/lib/stored-portfolio-hint';
import { useAfterlightActive } from '@/lib/use-afterlight-active';
import { useSyntheticPriceSeeds } from '@/lib/use-synthetic-price-seeds';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import type { Balance, Chain } from '@stackr/models';
import { useBalances, usePriceHistory, usePrices, useStockQuotes } from '@stackr/queries';
import { formatFiat } from '@stackr/services';
import { Button, Card } from '@stackr/ui';
import { useAtomValue } from 'jotai';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect } from 'react';

// Load secondary panels only for portfolios with the relevant holdings or wallets.
const Collectibles = dynamic(() =>
  import('@/components/collectibles').then((module) => module.Collectibles)
);
const LiquidationHealth = dynamic(() =>
  import('@/components/liquidation-health').then((module) => module.LiquidationHealth)
);

// Only a visitor on the Afterlight palette with nothing saved loads the landing.
const AfterlightLanding = dynamic(() =>
  import('@/components/afterlight/afterlight-landing').then((module) => module.AfterlightLanding)
);

const PortfolioBreakdown = dynamic(() =>
  import('@/components/portfolio-breakdown').then((module) => module.PortfolioBreakdown)
);
const RecentActivity = dynamic(() =>
  import('@/components/recent-activity').then((module) => module.RecentActivity)
);

export default function DashboardPage() {
  const wallets = useAtomValue(walletsAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const currency = useAtomValue(currencyAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);
  const btcUnit = useAtomValue(btcUnitAtom);
  const allHoldings = useAtomValue(holdingsAtom);
  const demoHoldingIds = useAtomValue(demoHoldingIdsAtom);
  const afterlightActive = useAfterlightActive();

  // Declared after the stored atoms above, so their first read is under way
  // before the first-paint hint is cleared.
  useEffect(clearStoredPortfolioHint, []);

  // Connected addresses that are not already watch-listed become virtual
  // wallets, so an ETH or SOL account reached through a wallet renders through
  // the same card as a watch-only address.
  const connectedWallets = buildConnectedWallets(wallets, connectedAddresses);
  const allWallets = [...wallets, ...connectedWallets];
  const connectedKeys = connectedAddressKeys(connectedAddresses);

  // Live wallets query remote chain adapters; synthetic demo wallets resolve
  // deterministically so the demo never fails on keyless or rate-limited APIs.
  const liveWallets = allWallets.filter((w) => !isDemoWallet(w));
  const liveWalletIndexById = new Map(liveWallets.map((w, idx) => [w.id, idx]));

  // Demo entries are never summed with real ones: once any live wallet or real
  // holding exists, totals count only the real entries.
  const realHoldings = allHoldings.filter(({ id }) => !demoHoldingIds.has(id));
  const hasDemoEntries = liveWallets.length < allWallets.length || demoHoldingIds.size > 0;
  const excludeDemoFromTotal =
    hasDemoEntries && (liveWallets.length > 0 || realHoldings.length > 0);
  const holdings = excludeDemoFromTotal ? realHoldings : allHoldings;
  const totalWallets = excludeDemoFromTotal ? liveWallets : allWallets;

  // Addresses (watched + connected) feed the liquidation-health adapters,
  // grouped by chain: EVM -> Aave, Solana -> Kamino, Stacks -> Zest + Granite.
  const evmAddresses = [
    ...new Set(totalWallets.filter((w) => w.chain === 'eth').map((w) => w.address)),
  ];
  const solAddresses = [
    ...new Set(totalWallets.filter((w) => w.chain === 'sol').map((w) => w.address)),
  ];

  // STX addresses feed Stacks liquidation health (Zest, Granite, Arkadiko).
  const stxAddresses = [
    ...new Set(totalWallets.filter((w) => w.chain === 'stx').map((w) => w.address)),
  ];

  // Watched + connected Stacks and Bitcoin addresses feed the Collectibles section.
  const collectibleAddresses = buildCollectibleAddresses(liveWallets);
  const hasDemoCollectibleWallets = allWallets.some(
    (w) => isDemoWallet(w) && NFT_SUPPORTED_CHAINS.includes(w.chain)
  );

  const liveBalanceQueries = useBalances(liveWallets);

  const cryptoHoldings = holdings.filter(
    (h): h is Extract<typeof h, { type: 'crypto' }> => h.type === 'crypto'
  );

  const uniqueChains = [
    ...new Set([...totalWallets.map((w) => w.chain), ...cryptoHoldings.map((h) => h.chain)]),
  ] as Chain[];

  const isPureDemoCrypto =
    allWallets.length > 0 && liveWallets.length === 0 && cryptoHoldings.length === 0;

  // Demo wallets are valued at the shared synthetic price, seeded from a live
  // quote when one loads (a price lookup only: no demo address is sent).
  const demoChains = [...new Set(allWallets.filter(isDemoWallet).map((w) => w.chain))];
  const syntheticSeeds = useSyntheticPriceSeeds(demoChains);

  const {
    data: livePrices,
    isError: livePricesError,
    isLoading: livePricesLoading,
    refetch: retryPrices,
  } = usePrices(isPureDemoCrypto ? [] : uniqueChains, currency);

  const prices = isPureDemoCrypto
    ? getDemoPrices(uniqueChains, currency, syntheticSeeds)
    : livePrices;
  const pricesError = isPureDemoCrypto ? false : livePricesError;
  const pricesLoading = isPureDemoCrypto ? false : livePricesLoading;

  const primaryChain = uniqueChains[0];
  const { data: livePriceHistory } = usePriceHistory(primaryChain ?? 'btc', 7, currency, {
    enabled: !isPureDemoCrypto && Boolean(primaryChain),
  });

  const priceMap = new Map(
    prices
      ?.filter((p) => p.fiatPrice > 0 && Number.isFinite(p.fiatPrice))
      .map((p) => [p.chain, p]) ?? []
  );

  const resolvedBalances = allWallets.map(
    (
      wallet
    ): {
      data?: Balance;
      isLoading: boolean;
      isError: boolean;
    } => {
      if (isDemoWallet(wallet)) {
        return {
          data: getDemoBalance(wallet.chain, wallet.address),
          isLoading: false,
          isError: false,
        };
      }
      const idx = liveWalletIndexById.get(wallet.id);
      const query = idx !== undefined ? liveBalanceQueries[idx] : undefined;
      return {
        data: query?.data,
        isLoading: query?.isLoading ?? false,
        isError: query?.isError ?? false,
      };
    }
  );

  // Wallet balances and manual holdings collapse to the same priced shape, so
  // a manual position is indistinguishable from a watched balance downstream.
  const walletPositions = allWallets.flatMap<CryptoPosition>((wallet, i) => {
    if (excludeDemoFromTotal && isDemoWallet(wallet)) return [];
    const balance = resolvedBalances[i]?.data;
    return balance ? [{ chain: wallet.chain, quantity: parseFloat(balance.balance) }] : [];
  });
  const manualPositions = cryptoHoldings.map<CryptoPosition>((h) => ({
    chain: h.chain,
    quantity: h.quantity,
  }));

  const { cryptoTotal, perChain, weightedChange } = aggregateCryptoPositions(
    [...walletPositions, ...manualPositions],
    [...priceMap.values()]
  );

  // Cash total
  const cashHoldings = holdings.filter((h) => h.type === 'cash');
  const cashTotal = cashHoldings.reduce((sum, h) => (h.type === 'cash' ? sum + h.amount : sum), 0);

  // Stock total
  const stockHoldings = holdings.filter(
    (h): h is Extract<typeof h, { type: 'stock' }> => h.type === 'stock'
  );
  const stockSymbols = stockHoldings.map((h) => h.symbol);
  const {
    data: stockQuotes,
    isLoading: stockQuotesLoading,
    refetch: retryStockQuotes,
  } = useStockQuotes(stockSymbols);
  const quoteMap = new Map(
    stockQuotes?.filter((q) => Number.isFinite(q.price) && q.price > 0).map((q) => [q.symbol, q]) ??
      []
  );
  const stockTotal = stockHoldings.reduce((sum, h) => {
    const quote = quoteMap.get(h.symbol);
    return sum + (quote ? quote.price * h.shares : 0);
  }, 0);

  // Gold and self-valued assets — the rest of "all you stack"
  const goldHoldings = holdings.filter(
    (h): h is Extract<typeof h, { type: 'gold' }> => h.type === 'gold'
  );
  const assetHoldings = holdings.filter(
    (h): h is Extract<typeof h, { type: 'asset' }> => h.type === 'asset'
  );
  const isPureDemoGold = useAtomValue(onlyDemoGoldAtom);
  const {
    data: liveGoldPrice,
    isLoading: liveGoldLoading,
    refetch: retryGoldPrice,
  } = useGoldPrice(currency, goldHoldings.length > 0 && !isPureDemoGold);

  const goldPrice = isPureDemoGold ? getDemoGoldPrice(currency) : liveGoldPrice;
  const goldLoading = isPureDemoGold ? false : goldHoldings.length > 0 && liveGoldLoading;
  const ounce = goldPrice?.fiatPerOunce;
  const validGold = ounce !== undefined && Number.isFinite(ounce) && ounce > 0;
  const goldTotal = sumGoldValue(goldHoldings, validGold ? ounce : undefined);
  const assetTotal = sumAssetValue(assetHoldings);

  const totalFiat = cryptoTotal + cashTotal + stockTotal + goldTotal + assetTotal;

  const allLoaded =
    !pricesLoading &&
    !(stockHoldings.length > 0 && stockQuotesLoading) &&
    !goldLoading &&
    liveBalanceQueries.every((q) => !q.isLoading);

  const missingPrices = uniqueChains.some((chain) => !priceMap.has(chain));
  const missingBalances = liveBalanceQueries.some((q) => !q.data);
  const missingStocks = stockHoldings.some((h) => !quoteMap.has(h.symbol));
  const missingGold = goldHoldings.length > 0 && !validGold;
  const incomplete =
    allLoaded && (missingPrices || missingBalances || missingStocks || missingGold);

  // Only flag the summary as failed when the total genuinely couldn't be
  // computed — a partial total (e.g. cash priced fine, one wallet's balance
  // read failed) is still a real, useful number, not a dash.
  const summaryError = incomplete && totalFiat === 0;

  const stockValues = stockHoldings.flatMap((h) => {
    const quote = quoteMap.get(h.symbol);
    return quote ? [{ symbol: h.symbol, fiatValue: quote.price * h.shares }] : [];
  });

  const primarySparkline = isPureDemoCrypto
    ? primaryChain
      ? getDemoSparkline(primaryChain, currency, syntheticSeeds)
      : undefined
    : livePriceHistory?.map((p) => p.price);
  const hasAnything = allWallets.length > 0 || allHoldings.length > 0;
  const hasNonCryptoSummary = cashTotal > 0 || stockTotal > 0 || goldTotal > 0 || assetTotal > 0;

  if (!hasAnything && afterlightActive) {
    return (
      <>
        <Header />
        <main data-afterlight-only>
          <AfterlightLanding />
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main className="page-shell">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">Portfolio</h1>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/holdings/add">+ Holding</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/wallet/add">+ Wallet</Link>
            </Button>
          </div>
        </div>

        {!hasAnything ? (
          <FirstRunHero />
        ) : (
          <>
            <DemoNotice excludedFromTotal={excludeDemoFromTotal} />
            {incomplete && (
              <div
                role="status"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 border border-warning/40 bg-warning/5 p-3 text-sm"
              >
                <span>Some balances or quotes are unavailable. Totals exclude missing values.</span>
                <button
                  type="button"
                  className="afterlight-control cursor-pointer font-medium text-primary underline underline-offset-4"
                  onClick={() => {
                    if (missingPrices) void retryPrices();
                    if (missingStocks) void retryStockQuotes();
                    if (missingGold) void retryGoldPrice();
                    liveBalanceQueries.forEach((q) => {
                      if (!q.data) void q.refetch();
                    });
                  }}
                >
                  Retry missing data
                </button>
              </div>
            )}
            <PortfolioSummary
              totalFiat={totalFiat}
              currency={currency}
              change24h={allLoaded && !incomplete && cryptoTotal > 0 ? weightedChange : undefined}
              changeLabel={cryptoTotal === totalFiat ? '24h' : '24h · crypto'}
              sparklineData={
                uniqueChains.length === 1 && cryptoTotal === totalFiat && !incomplete
                  ? primarySparkline
                  : undefined
              }
              isLoading={!allLoaded}
              isError={summaryError}
              hideBalance={hideBalance}
            />

            {allLoaded && totalFiat > 0 && (
              <PortfolioBreakdown
                perChain={perChain}
                holdings={{
                  cash: cashTotal,
                  gold: goldTotal,
                  assets: assetTotal,
                  stocks: stockValues,
                }}
                currency={currency}
              />
            )}

            {/* Non-crypto wealth summary cards */}
            {hasNonCryptoSummary && (
              <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {cashTotal > 0 && (
                  <Link href="/holdings">
                    <Card className="p-3 transition-colors hover:border-ring">
                      <div className="text-xs text-muted-foreground">Cash</div>
                      <div className="mt-1 font-mono text-sm font-medium">
                        {maskFiat(formatFiat(cashTotal, currency), hideBalance)}
                      </div>
                    </Card>
                  </Link>
                )}
                {stockTotal > 0 && (
                  <Link href="/holdings">
                    <Card className="p-3 transition-colors hover:border-ring">
                      <div className="text-xs text-muted-foreground">Stocks</div>
                      <div className="mt-1 font-mono text-sm font-medium">
                        {maskFiat(formatFiat(stockTotal, currency), hideBalance)}
                      </div>
                    </Card>
                  </Link>
                )}
                {goldTotal > 0 && (
                  <Link href="/holdings">
                    <Card className="p-3 transition-colors hover:border-ring">
                      <div className="text-xs text-muted-foreground">Gold</div>
                      <div className="mt-1 font-mono text-sm font-medium">
                        {maskFiat(formatFiat(goldTotal, currency), hideBalance)}
                      </div>
                    </Card>
                  </Link>
                )}
                {assetTotal > 0 && (
                  <Link href="/holdings">
                    <Card className="p-3 transition-colors hover:border-ring">
                      <div className="text-xs text-muted-foreground">Assets</div>
                      <div className="mt-1 font-mono text-sm font-medium">
                        {maskFiat(formatFiat(assetTotal, currency), hideBalance)}
                      </div>
                    </Card>
                  </Link>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3">
              {allWallets.map((wallet, i) => {
                const resolved = resolvedBalances[i];
                const isDemo = isDemoWallet(wallet);
                const walletPrice = isDemo
                  ? getDemoPrices([wallet.chain], currency, syntheticSeeds)[0]
                  : priceMap.get(wallet.chain);
                const walletSparkline = isDemoWallet(wallet)
                  ? getDemoSparkline(wallet.chain, currency, syntheticSeeds)
                  : uniqueChains.length > 1 && wallet.chain === primaryChain
                    ? primarySparkline
                    : undefined;
                return (
                  <WalletCard
                    key={wallet.id}
                    wallet={wallet}
                    balance={resolved?.data}
                    isLoading={resolved?.isLoading}
                    isError={
                      !isDemo &&
                      (resolved?.isError ||
                        pricesError ||
                        (!pricesLoading && !priceMap.has(wallet.chain)))
                    }
                    sparklineData={walletSparkline}
                    price={walletPrice}
                    currency={currency}
                    connected={isConnectedWallet(connectedKeys, wallet)}
                    hideBalance={hideBalance}
                    btcUnit={btcUnit}
                  />
                );
              })}
            </div>

            {(evmAddresses.length > 0 || solAddresses.length > 0 || stxAddresses.length > 0) && (
              <WidgetErrorBoundary label="Liquidation health">
                <LiquidationHealth
                  addressesByChain={{ eth: evmAddresses, sol: solAddresses, stx: stxAddresses }}
                  hideBalance={hideBalance}
                />
              </WidgetErrorBoundary>
            )}

            {(hasCollectibleAddresses(collectibleAddresses) || hasDemoCollectibleWallets) && (
              <WidgetErrorBoundary label="Collectibles">
                <Collectibles
                  addressesByChain={collectibleAddresses}
                  demoWallets={allWallets}
                  hideBalance={hideBalance}
                />
              </WidgetErrorBoundary>
            )}

            <WidgetErrorBoundary label="Recent activity">
              <RecentActivity wallets={allWallets} hideBalance={hideBalance} />
            </WidgetErrorBoundary>
          </>
        )}
      </main>
    </>
  );
}
