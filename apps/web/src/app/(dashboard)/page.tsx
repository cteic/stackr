'use client';

import { Collectibles } from '@/components/collectibles';
import { DemoNotice } from '@/components/demo-notice';
import { FirstRunHero } from '@/components/first-run-hero';
import { Header } from '@/components/header';
import { LiquidationHealth } from '@/components/liquidation-health';
import { PortfolioBreakdown } from '@/components/portfolio-breakdown';
import { PortfolioSummary } from '@/components/portfolio-summary';
import { RecentActivity } from '@/components/recent-activity';
import { WalletCard } from '@/components/wallet-card';
import { WidgetErrorBoundary } from '@/components/widget-error-boundary';
import {
  buildConnectedWallets,
  connectedAddressKeys,
  isConnectedWallet,
} from '@/lib/connected-wallets';
import { useGoldPrice } from '@/lib/gold-price-queries';
import { holdingsAtom } from '@/lib/holdings-store';
import { maskFiat } from '@/lib/mask-fiat';
import {
  aggregateCryptoPositions,
  sumAssetValue,
  sumGoldValue,
  type CryptoPosition,
} from '@/lib/portfolio-aggregation';
import { currencyAtom, hideBalanceAtom } from '@/lib/settings-store';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import type { Chain } from '@stackr/models';
import { useBalances, usePriceHistory, usePrices, useStockQuotes } from '@stackr/queries';
import { formatFiat } from '@stackr/services';
import { Button, Card } from '@stackr/ui';
import { useAtomValue } from 'jotai';
import Link from 'next/link';

export default function DashboardPage() {
  const wallets = useAtomValue(walletsAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const currency = useAtomValue(currencyAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);
  const holdings = useAtomValue(holdingsAtom);

  // Connected addresses that are not already watch-listed become virtual
  // wallets, so an ETH or SOL account reached through a wallet renders through
  // the same card as a watch-only address.
  const connectedWallets = buildConnectedWallets(wallets, connectedAddresses);
  const allWallets = [...wallets, ...connectedWallets];
  const connectedKeys = connectedAddressKeys(connectedAddresses);

  // Addresses (watched + connected) feed the liquidation-health adapters,
  // grouped by chain: EVM → Aave, Solana → Kamino, Stacks → Zest + Granite.
  const evmAddresses = [
    ...new Set(allWallets.filter((w) => w.chain === 'eth').map((w) => w.address)),
  ];
  const solAddresses = [
    ...new Set(allWallets.filter((w) => w.chain === 'sol').map((w) => w.address)),
  ];

  // STX addresses feed the SIP-9 NFT adapter (Collectibles section). More
  // chains plug in here as their NFT adapters land (#93).
  const stxAddresses = [
    ...new Set(allWallets.filter((w) => w.chain === 'stx').map((w) => w.address)),
  ];

  const balanceQueries = useBalances(allWallets);

  // Manual crypto positions are priced through the same feed as wallet balances,
  // so they need their chains in the price query too.
  const cryptoHoldings = holdings.filter(
    (h): h is Extract<typeof h, { type: 'crypto' }> => h.type === 'crypto'
  );

  const uniqueChains = [
    ...new Set([...allWallets.map((w) => w.chain), ...cryptoHoldings.map((h) => h.chain)]),
  ] as Chain[];
  const {
    data: prices,
    isError: pricesError,
    isLoading: pricesLoading,
    refetch: retryPrices,
  } = usePrices(uniqueChains, currency);

  const primaryChain = uniqueChains[0];
  const { data: priceHistory } = usePriceHistory(primaryChain ?? 'btc', 7, currency, {
    enabled: Boolean(primaryChain),
  });

  const priceMap = new Map(
    prices
      ?.filter((p) => p.fiatPrice > 0 && Number.isFinite(p.fiatPrice))
      .map((p) => [p.chain, p]) ?? []
  );

  // Wallet balances and manual holdings collapse to the same priced shape, so
  // a manual position is indistinguishable from a watched balance downstream.
  const walletPositions = allWallets.flatMap<CryptoPosition>((wallet, i) => {
    const balance = balanceQueries[i]?.data;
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
    isLoading: stocksLoading,
    refetch: retryStocks,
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
  const {
    data: goldPrice,
    isLoading: goldLoading,
    refetch: retryGold,
  } = useGoldPrice(currency, goldHoldings.length > 0);
  const ounce = goldPrice?.fiatPerOunce;
  const validGold = ounce !== undefined && Number.isFinite(ounce) && ounce > 0;
  const goldTotal = sumGoldValue(goldHoldings, validGold ? ounce : undefined);
  const assetTotal = sumAssetValue(assetHoldings);

  const totalFiat = cryptoTotal + cashTotal + stockTotal + goldTotal + assetTotal;

  const waitingForQuotes =
    (stockSymbols.length > 0 && stocksLoading) || (goldHoldings.length > 0 && goldLoading);
  const allLoaded =
    !pricesLoading && !waitingForQuotes && balanceQueries.every((q) => !q.isLoading);
  const missingStocks = stockSymbols.some((symbol) => !quoteMap.has(symbol));
  const missingGold = goldHoldings.length > 0 && !validGold;
  const missingPrices = uniqueChains.some((chain) => !priceMap.has(chain));
  const incomplete =
    allLoaded &&
    (missingPrices || missingStocks || missingGold || balanceQueries.some((q) => !q.data));

  // Only flag the summary as failed when the total genuinely couldn't be
  // computed — a partial total (e.g. cash priced fine, one wallet's balance
  // read failed) is still a real, useful number, not a dash.
  const summaryError = incomplete && totalFiat === 0;

  const allocations = perChain.map(({ chain, fiatValue }) => ({
    chain,
    fiatValue,
    percentage: totalFiat > 0 ? (fiatValue / totalFiat) * 100 : 0,
  }));

  const sparklineValues = priceHistory?.map((p) => p.price);
  const hasAnything = allWallets.length > 0 || holdings.length > 0;

  return (
    <>
      <Header />
      <main className="page-shell">
        <div className="mb-6 flex flex-wrap gap-3 items-center justify-between">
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
            <DemoNotice />
            {incomplete && (
              <div
                role="status"
                className="mb-4 flex flex-wrap items-center justify-between gap-2 border border-warning/40 p-3 text-sm"
              >
                <span>Some balances or prices are unavailable. Totals exclude missing values.</span>
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    if (missingPrices) void retryPrices();
                    if (missingStocks) void retryStocks();
                    if (missingGold) void retryGold();
                    balanceQueries.forEach((q) => {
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
              change24h={
                allLoaded && !incomplete && cryptoTotal === totalFiat ? weightedChange : undefined
              }
              sparklineData={
                uniqueChains.length === 1 && cryptoTotal === totalFiat && !incomplete
                  ? sparklineValues
                  : undefined
              }
              isLoading={!allLoaded}
              isError={summaryError}
              hideBalance={hideBalance}
            />

            {allLoaded && allocations.length > 0 && (
              <PortfolioBreakdown allocations={allocations} currency={currency} />
            )}

            {/* Holdings summary cards */}
            {(cashTotal > 0 || stockTotal > 0) && (
              <div className="grid grid-cols-2 gap-3 mb-4">
                {cashTotal > 0 && (
                  <Link href="/holdings">
                    <Card className="p-3 hover:border-ring transition-colors">
                      <div className="text-xs text-muted-foreground">Cash</div>
                      <div className="font-mono font-medium text-sm mt-1">
                        {maskFiat(formatFiat(cashTotal, currency), hideBalance)}
                      </div>
                    </Card>
                  </Link>
                )}
                {stockTotal > 0 && (
                  <Link href="/holdings">
                    <Card className="p-3 hover:border-ring transition-colors">
                      <div className="text-xs text-muted-foreground">Stocks</div>
                      <div className="font-mono font-medium text-sm mt-1">
                        {maskFiat(formatFiat(stockTotal, currency), hideBalance)}
                      </div>
                    </Card>
                  </Link>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3">
              {allWallets.map((wallet, i) => (
                <WalletCard
                  key={wallet.id}
                  wallet={wallet}
                  balance={balanceQueries[i]?.data}
                  isLoading={balanceQueries[i]?.isLoading}
                  isError={
                    balanceQueries[i]?.isError ||
                    pricesError ||
                    (!pricesLoading && !priceMap.has(wallet.chain))
                  }
                  sparklineData={
                    uniqueChains.length > 1 && wallet.chain === primaryChain
                      ? sparklineValues
                      : undefined
                  }
                  price={priceMap.get(wallet.chain)}
                  currency={currency}
                  connected={isConnectedWallet(connectedKeys, wallet)}
                  hideBalance={hideBalance}
                />
              ))}
            </div>

            {(evmAddresses.length > 0 || solAddresses.length > 0 || stxAddresses.length > 0) && (
              <WidgetErrorBoundary label="Liquidation health">
                <LiquidationHealth
                  addressesByChain={{ eth: evmAddresses, sol: solAddresses, stx: stxAddresses }}
                  hideBalance={hideBalance}
                />
              </WidgetErrorBoundary>
            )}

            {stxAddresses.length > 0 && (
              <WidgetErrorBoundary label="Collectibles">
                <Collectibles addressesByChain={{ stx: stxAddresses }} hideBalance={hideBalance} />
              </WidgetErrorBoundary>
            )}

            <WidgetErrorBoundary label="Recent activity">
              <RecentActivity wallets={allWallets} />
            </WidgetErrorBoundary>
          </>
        )}
      </main>
    </>
  );
}
