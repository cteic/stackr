'use client';

import { Header } from '@/components/header';
import { HyperliquidBuilderApproval } from '@/components/hyperliquid-builder-approval';
import { HyperliquidPaperControls } from '@/components/hyperliquid-paper-controls';
import { HyperliquidPaperPanel } from '@/components/hyperliquid-paper-panel';
import { CandleChartBody } from '@/components/market-candle-view';
import {
  computeOrderTicketMetrics,
  connectInjectedEvmAccount,
  describeHyperliquidSigningError,
  parsePositiveDecimalInput,
  resolveConfiguredHyperliquidBuilder,
  resolveInjectedEvmProvider,
  resolveLimitPriceInput,
  subscribeEvmAccountChanges,
} from '@/lib/hyperliquid-wallet';
import { approveLiveBuilderFee, submitLiveHyperliquidAction } from '@/lib/live-trade-actions';
import { firstLiveAddress } from '@/lib/live-wallets';
import {
  formatHyperliquidUsdPrice,
  formatOrderBookSpread,
  orderBookPriceDecimals,
} from '@/lib/orderbook-format';
import {
  canCancelLiveOrders,
  isBuilderFeeApproved,
  isLiveTradeMode,
  marketDataNetwork,
  PAPER_BANNER_TEXT,
  withPaperMarker,
  type TradeExecutionMode,
} from '@/lib/trade-mode';
import { walletsAtom } from '@/lib/wallet-store';
import {
  cancelPaperOrder,
  closePaperPosition,
  createInitialPaperAccount,
  derivePaperAccountSummary,
  parsePaperAccountStateResult,
  placePaperOrder,
  roundPaperOrderInput,
  tickPaperAccount,
  type PaperAccountState,
  type PaperOrderRounding,
} from '@stackr/features';
import {
  buildHyperliquidCancelAction,
  buildHyperliquidLimitOrderAction,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidMarkets,
  fetchHyperliquidMaxBuilderFee,
  fetchHyperliquidOpenOrders,
  fetchHyperliquidOrderBook,
  formatFiat,
  type HyperliquidCandleInterval,
  type HyperliquidLimitOrderAction,
  type HyperliquidMarket,
  type HyperliquidOpenOrder,
  type HyperliquidTimeInForce,
} from '@stackr/services';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
} from '@stackr/ui';
import { useQuery } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useEffect, useMemo, useState } from 'react';

const FEATURED_COINS = ['BTC', 'ETH', 'SOL', 'STX', 'SUI', 'HYPE'] as const;
const INTERVALS: readonly HyperliquidCandleInterval[] = ['15m', '1h', '4h', '1d'];
const LEVERAGE_PRESETS = [1, 2, 5, 10, 20] as const;
const PAPER_STORAGE_KEY = 'stackr.hyperliquid.paper.v1';

function formatCompactUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return formatFiat(value, 'usd');
}

export default function TradePage() {
  const wallets = useAtomValue(walletsAtom);
  const firstEthAddress = useMemo(() => firstLiveAddress(wallets, 'eth'), [wallets]);

  const [selectedCoin, setSelectedCoin] = useState<string>('BTC');
  const [interval, setInterval] = useState<HyperliquidCandleInterval>('1h');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [leverage, setLeverage] = useState<number>(5);
  const [limitPriceInput, setLimitPriceInput] = useState<string>('');
  const [sizeInput, setSizeInput] = useState<string>('0.05');
  const [tif, setTif] = useState<HyperliquidTimeInForce>('Gtc');
  const [reduceOnly, setReduceOnly] = useState<boolean>(false);
  const [executionMode, setExecutionMode] = useState<TradeExecutionMode>('paper');
  const [paperState, setPaperState] = useState<PaperAccountState>(() =>
    createInitialPaperAccount()
  );
  const [paperHydrated, setPaperHydrated] = useState<boolean>(false);
  const [paperResetNotice, setPaperResetNotice] = useState<boolean>(false);
  const isPaperMode = executionMode === 'paper';
  const isLiveMode = isLiveTradeMode(executionMode);
  const isTestnet = executionMode === 'testnet';
  const [connectedSigner, setConnectedSigner] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [orderStatus, setOrderStatus] = useState<{
    mode: TradeExecutionMode;
    kind: 'ok' | 'err';
    message: string;
  } | null>(null);
  const [cancellingOid, setCancellingOid] = useState<number | null>(null);
  const [cancelStatus, setCancelStatus] = useState<{
    mode: TradeExecutionMode;
    kind: 'ok' | 'err';
    message: string;
  } | null>(null);
  const [approvingBuilder, setApprovingBuilder] = useState<boolean>(false);
  const [builderApprovedFor, setBuilderApprovedFor] = useState<string | null>(null);
  const [accountAddressInput, setAccountAddressInput] = useState<string>('');
  const configuredBuilder = useMemo(() => resolveConfiguredHyperliquidBuilder(), []);

  const effectiveAccountAddress = (
    accountAddressInput.trim() ||
    connectedSigner ||
    firstEthAddress
  ).trim();
  const isValidEthAddress = /^0x[0-9a-fA-F]{40}$/.test(effectiveAccountAddress);

  const network = marketDataNetwork(executionMode);
  const showLiveCancel = canCancelLiveOrders({
    mode: executionMode,
    connectedSigner,
    viewedAddress: effectiveAccountAddress,
  });
  // An approval counts only for the network and account that signed it.
  const builderApprovalKey = `${network}:${connectedSigner ?? ''}`;
  const builderFeeQuery = useQuery({
    queryKey: [
      'hyperliquid',
      network,
      'maxBuilderFee',
      connectedSigner,
      configuredBuilder?.config.b ?? '',
    ],
    queryFn: () =>
      fetchHyperliquidMaxBuilderFee(connectedSigner ?? '', configuredBuilder?.config.b ?? '', {
        isTestnet,
      }),
    enabled: isLiveMode && connectedSigner !== null && configuredBuilder !== null,
    staleTime: 60_000,
  });
  const builderApproved =
    builderApprovedFor === builderApprovalKey ||
    (configuredBuilder !== null &&
      isBuilderFeeApproved(builderFeeQuery.data, configuredBuilder.config.f));

  const marketsQuery = useQuery({
    queryKey: ['hyperliquid', network, 'markets'],
    queryFn: () => fetchHyperliquidMarkets({ isTestnet }),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

  const marketsByCoin = useMemo(
    () => new Map<string, HyperliquidMarket>((marketsQuery.data ?? []).map((m) => [m.coin, m])),
    [marketsQuery.data]
  );

  const featuredMarkets = useMemo(() => {
    const all = marketsQuery.data ?? [];
    const picked: HyperliquidMarket[] = [];
    for (const coin of FEATURED_COINS) {
      const m = marketsByCoin.get(coin);
      if (m !== undefined) picked.push(m);
    }
    return picked.length > 0 ? picked : all.slice(0, 6);
  }, [marketsQuery.data, marketsByCoin]);

  const activeMarket = useMemo(
    () => (marketsQuery.data ?? []).find((m) => m.coin === selectedCoin) ?? null,
    [marketsQuery.data, selectedCoin]
  );

  const candlesQuery = useQuery({
    queryKey: ['hyperliquid', network, 'candles', selectedCoin, interval],
    queryFn: () => fetchHyperliquidCandles(selectedCoin, interval, undefined, { isTestnet }),
    staleTime: 30_000,
  });

  const bookQuery = useQuery({
    queryKey: ['hyperliquid', network, 'l2Book', selectedCoin],
    queryFn: () => fetchHyperliquidOrderBook(selectedCoin, { isTestnet }),
    staleTime: 5_000,
    refetchInterval: 10_000,
  });

  // Book rows are not tied to a loaded market, so 0 size decimals (the widest
  // perp tick) stands in until the market metadata arrives.
  const bookSzDecimals = activeMarket?.szDecimals ?? 0;
  const bookDecimals = useMemo(() => {
    const book = bookQuery.data;
    if (book === undefined) return 0;
    const shown = [...book.asks.slice(0, 6), ...book.bids.slice(0, 6)];
    return orderBookPriceDecimals(
      shown.map((level) => level.price),
      bookSzDecimals
    );
  }, [bookQuery.data, bookSzDecimals]);

  const accountQuery = useQuery({
    queryKey: ['hyperliquid', network, 'account', effectiveAccountAddress],
    queryFn: () => fetchHyperliquidAccount(effectiveAccountAddress, { isTestnet }),
    enabled: isLiveMode && isValidEthAddress,
    staleTime: 15_000,
  });

  const openOrdersQuery = useQuery({
    queryKey: ['hyperliquid', network, 'openOrders', effectiveAccountAddress],
    queryFn: () => fetchHyperliquidOpenOrders(effectiveAccountAddress, { isTestnet }),
    enabled: isLiveMode && isValidEthAddress,
    staleTime: 15_000,
    refetchInterval: 20_000,
  });

  useEffect(() => {
    if (connectedSigner === null) return;
    const provider = resolveInjectedEvmProvider();
    if (provider === null) return;
    return subscribeEvmAccountChanges(provider, (nextAccount) => {
      setConnectedSigner(nextAccount);
    });
  }, [connectedSigner]);

  const limitPriceState = useMemo(
    () => resolveLimitPriceInput(limitPriceInput, activeMarket?.markPx),
    [limitPriceInput, activeMarket?.markPx]
  );

  const resolvedPrice = limitPriceState.price ?? 0;

  const resolvedSize = useMemo(() => parsePositiveDecimalInput(sizeInput) ?? 0, [sizeInput]);

  const sizeError = useMemo(
    () =>
      sizeInput.trim() !== '' && resolvedSize <= 0 ? 'Enter a valid positive order size.' : null,
    [sizeInput, resolvedSize]
  );

  const orderPreviewState = useMemo((): {
    action: HyperliquidLimitOrderAction | null;
    error: string | null;
  } => {
    if (
      activeMarket === null ||
      !limitPriceState.valid ||
      resolvedPrice <= 0 ||
      resolvedSize <= 0
    ) {
      return { action: null, error: null };
    }
    try {
      return {
        action: buildHyperliquidLimitOrderAction({
          assetIndex: activeMarket.assetIndex,
          isBuy: side === 'buy',
          limitPx: resolvedPrice,
          size: resolvedSize,
          reduceOnly,
          tif,
          szDecimals: activeMarket.szDecimals,
          ...(configuredBuilder !== null && builderApproved
            ? { builder: configuredBuilder.config }
            : {}),
        }),
        error: null,
      };
    } catch (err) {
      return {
        action: null,
        error: err instanceof Error ? err.message : 'This order does not fit the market rules.',
      };
    }
  }, [
    activeMarket,
    limitPriceState.valid,
    resolvedPrice,
    resolvedSize,
    side,
    reduceOnly,
    tif,
    configuredBuilder,
    builderApproved,
  ]);
  const orderPreview = orderPreviewState.action;
  const roundedOrder = orderPreview?.orders[0] ?? null;

  const markPricesByCoin = useMemo(
    () => new Map<string, number>((marketsQuery.data ?? []).map((m) => [m.coin, m.markPx])),
    [marketsQuery.data]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = parsePaperAccountStateResult(window.localStorage.getItem(PAPER_STORAGE_KEY));
      setPaperState(stored.state);
      setPaperResetNotice(stored.reset);
    } catch {
      // Storage blocked (e.g. private browsing); continue with in-memory synthetic account.
    }
    setPaperHydrated(true);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    function handleStorage(event: StorageEvent) {
      if (event.key !== PAPER_STORAGE_KEY || event.newValue === null) return;
      const stored = parsePaperAccountStateResult(event.newValue);
      if (stored.reset) return;
      setPaperState(stored.state);
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    if (!paperHydrated || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(PAPER_STORAGE_KEY, JSON.stringify(paperState));
    } catch {
      // Quota exceeded or storage blocked; keep in-memory state working.
    }
  }, [paperState, paperHydrated]);

  useEffect(() => {
    if (!isPaperMode || !paperHydrated || markPricesByCoin.size === 0) return;
    setPaperState((prev) => tickPaperAccount(prev, markPricesByCoin));
  }, [isPaperMode, markPricesByCoin, paperHydrated]);

  const paperSummary = useMemo(
    () => derivePaperAccountSummary(paperState, markPricesByCoin),
    [paperState, markPricesByCoin]
  );

  const effectiveLeverage = useMemo(
    () => Math.min(leverage, activeMarket?.maxLeverage ?? 20),
    [leverage, activeMarket?.maxLeverage]
  );

  // Paper rounds typed input exactly as the live order builder does before it signs.
  const paperRounding = useMemo((): PaperOrderRounding | null => {
    if (activeMarket === null || resolvedSize <= 0) return null;
    if (orderType === 'limit' && (!limitPriceState.valid || resolvedPrice <= 0)) return null;
    return roundPaperOrderInput({
      size: resolvedSize,
      limitPx: orderType === 'limit' ? resolvedPrice : undefined,
      szDecimals: activeMarket.szDecimals,
    });
  }, [activeMarket, resolvedSize, orderType, limitPriceState.valid, resolvedPrice]);

  // Paper estimates use the rounded order, so the ticket matches what fills.
  const paperOrder =
    isPaperMode && paperRounding !== null && paperRounding.ok ? paperRounding : null;
  const ticketSize = paperOrder === null ? resolvedSize : paperOrder.size;
  const ticketLimitPx = paperOrder?.limitPx ?? resolvedPrice;

  const ticketMetrics = useMemo(
    () =>
      computeOrderTicketMetrics({
        price: isPaperMode && orderType === 'market' ? (activeMarket?.markPx ?? 0) : ticketLimitPx,
        size: ticketSize,
        leverage: effectiveLeverage,
        side,
        maxLeverage: activeMarket?.maxLeverage,
      }),
    [
      isPaperMode,
      orderType,
      activeMarket?.markPx,
      activeMarket?.maxLeverage,
      ticketLimitPx,
      ticketSize,
      effectiveLeverage,
      side,
    ]
  );

  const notionalUsd =
    isLiveMode && roundedOrder !== null
      ? Number(roundedOrder.p) * Number(roundedOrder.s)
      : ticketMetrics.notionalUsd;

  const paperRoundingChanged =
    paperRounding !== null &&
    paperRounding.ok &&
    (paperRounding.size !== resolvedSize ||
      (paperRounding.limitPx !== undefined && paperRounding.limitPx !== resolvedPrice));

  function handleSubmitPaperOrder() {
    if (activeMarket === null || paperRounding === null) return;
    if (!paperRounding.ok) {
      setOrderStatus({
        mode: executionMode,
        kind: 'err',
        message: withPaperMarker(paperRounding.error),
      });
      return;
    }
    const outcome = placePaperOrder(
      paperState,
      {
        coin: activeMarket.coin,
        szDecimals: activeMarket.szDecimals,
        side,
        orderType,
        size: paperRounding.size,
        limitPx: paperRounding.limitPx,
        leverage: effectiveLeverage,
        maxLeverage: activeMarket.maxLeverage,
        reduceOnly,
        tif,
      },
      activeMarket.markPx
    );
    if (!outcome.ok) {
      setOrderStatus({ mode: executionMode, kind: 'err', message: withPaperMarker(outcome.error) });
      return;
    }
    setPaperState(outcome.state);
    setOrderStatus({
      mode: executionMode,
      kind: 'ok',
      message: withPaperMarker(
        outcome.status === 'filled'
          ? `${side === 'buy' ? 'Buy' : 'Sell'} filled: ${outcome.fill.size} ${activeMarket.coin} at ${formatFiat(outcome.fill.price, 'usd')}`
          : `${side === 'buy' ? 'Buy' : 'Sell'} limit order resting: ${outcome.order.size} ${activeMarket.coin} at ${formatFiat(outcome.order.limitPx, 'usd')}`
      ),
    });
  }

  function handleClosePaperPosition(coin: string) {
    const markPx = markPricesByCoin.get(coin);
    if (markPx === undefined) return;
    const closed = closePaperPosition(paperState, coin, markPx);
    if (!closed.ok) {
      setOrderStatus({ mode: executionMode, kind: 'err', message: withPaperMarker(closed.error) });
      return;
    }
    setPaperState(closed.state);
    setOrderStatus({
      mode: executionMode,
      kind: 'ok',
      message: withPaperMarker(
        `Closed ${coin} position at ${formatFiat(markPx, 'usd')}, realized PnL ${closed.fill.realizedPnlUsd >= 0 ? '+' : ''}${formatFiat(closed.fill.realizedPnlUsd, 'usd')}`
      ),
    });
  }

  function handleCancelPaperOrder(oid: number) {
    setPaperState((prev) => cancelPaperOrder(prev, oid));
    setOrderStatus({
      mode: executionMode,
      kind: 'ok',
      message: withPaperMarker(`Cancelled order #${oid}`),
    });
  }

  function handleResetPaperAccount() {
    setPaperState(createInitialPaperAccount());
    setPaperResetNotice(false);
    setOrderStatus({
      mode: executionMode,
      kind: 'ok',
      message: withPaperMarker('Demo account reset to $100,000.00 simulated USDC'),
    });
  }

  async function handleConnectSigner() {
    setOrderStatus(null);
    const provider = resolveInjectedEvmProvider();
    if (provider === null) {
      setOrderStatus({
        mode: executionMode,
        kind: 'err',
        message: 'No EVM browser wallet detected. Install Stackr Extension or MetaMask to sign.',
      });
      return;
    }
    try {
      const account = await connectInjectedEvmAccount(provider);
      setConnectedSigner(account);
    } catch (err) {
      setOrderStatus({
        mode: executionMode,
        kind: 'err',
        message: err instanceof Error ? err.message : 'Wallet connection was rejected.',
      });
    }
  }

  async function handleSignAndSubmit() {
    if (!isLiveMode || orderPreview === null || connectedSigner === null || submitting) return;
    const provider = resolveInjectedEvmProvider();
    if (provider === null) {
      setOrderStatus({
        mode: executionMode,
        kind: 'err',
        message: 'Browser wallet provider is no longer available.',
      });
      return;
    }
    setSubmitting(true);
    setOrderStatus(null);
    try {
      const result = await submitLiveHyperliquidAction({
        mode: executionMode,
        provider,
        account: connectedSigner,
        action: orderPreview,
      });
      if (result === null) return;
      setOrderStatus({
        mode: executionMode,
        kind: result.status,
        message:
          result.status === 'ok'
            ? `Order accepted on Hyperliquid ${isTestnet ? 'Testnet' : 'Mainnet'}.`
            : `Exchange rejected order: ${JSON.stringify(result.response)}`,
      });
      if (result.status === 'ok' && isValidEthAddress) {
        void openOrdersQuery.refetch();
        void accountQuery.refetch();
      }
    } catch (err) {
      setOrderStatus({
        mode: executionMode,
        kind: 'err',
        message: describeHyperliquidSigningError(err),
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproveBuilderFee() {
    if (!isLiveMode || configuredBuilder === null || connectedSigner === null || approvingBuilder) {
      return;
    }
    const provider = resolveInjectedEvmProvider();
    if (provider === null) {
      setOrderStatus({
        mode: executionMode,
        kind: 'err',
        message: 'Browser wallet provider is no longer available.',
      });
      return;
    }
    setApprovingBuilder(true);
    setOrderStatus(null);
    try {
      const result = await approveLiveBuilderFee({
        mode: executionMode,
        provider,
        account: connectedSigner,
        builder: configuredBuilder.config.b,
        maxFeeRate: configuredBuilder.maxFeeRate,
      });
      if (result === null) return;
      if (result.status === 'ok') {
        setBuilderApprovedFor(builderApprovalKey);
        void builderFeeQuery.refetch();
        setOrderStatus({
          mode: executionMode,
          kind: 'ok',
          message: `Approved optional Stackr builder fee (max ${configuredBuilder.maxFeeRate}).`,
        });
      } else {
        setOrderStatus({
          mode: executionMode,
          kind: 'err',
          message: `Builder approval rejected: ${JSON.stringify(result.response)}`,
        });
      }
    } catch (err) {
      setOrderStatus({
        mode: executionMode,
        kind: 'err',
        message: describeHyperliquidSigningError(err),
      });
    } finally {
      setApprovingBuilder(false);
    }
  }

  async function handleCancelOrder(order: HyperliquidOpenOrder) {
    if (!showLiveCancel || connectedSigner === null || cancellingOid !== null) return;
    const market = marketsByCoin.get(order.coin);
    if (market === undefined) {
      setCancelStatus({
        mode: executionMode,
        kind: 'err',
        message: `Could not resolve asset index for ${order.coin}.`,
      });
      return;
    }
    const provider = resolveInjectedEvmProvider();
    if (provider === null) {
      setCancelStatus({
        mode: executionMode,
        kind: 'err',
        message: 'Browser wallet provider is no longer available.',
      });
      return;
    }

    setCancellingOid(order.oid);
    setCancelStatus(null);
    try {
      const action = buildHyperliquidCancelAction({
        assetIndex: market.assetIndex,
        orderId: order.oid,
      });
      const result = await submitLiveHyperliquidAction({
        mode: executionMode,
        provider,
        account: connectedSigner,
        action,
      });
      if (result === null) return;
      setCancelStatus({
        mode: executionMode,
        kind: result.status,
        message:
          result.status === 'ok'
            ? `Cancelled ${order.coin} order #${order.oid} on ${isTestnet ? 'Testnet' : 'Mainnet'}.`
            : `Exchange rejected cancel: ${JSON.stringify(result.response)}`,
      });
      if (result.status === 'ok') {
        await openOrdersQuery.refetch();
        void accountQuery.refetch();
      }
    } catch (err) {
      setCancelStatus({
        mode: executionMode,
        kind: 'err',
        message: describeHyperliquidSigningError(err),
      });
    } finally {
      setCancellingOid(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="page-shell space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">Hyperliquid Perps</h1>
              <Badge variant="info" className="font-mono text-xs whitespace-nowrap">
                Non-custodial L1 DEX
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Live Hyperliquid orderbook, funding rates, candles, and EIP-712 order builder. Keys
              stay in your wallet.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {featuredMarkets.map((market) => {
              const active = market.coin === selectedCoin;
              return (
                <Button
                  key={market.coin}
                  size="sm"
                  variant={active ? 'primary' : 'outline'}
                  className="font-mono text-xs"
                  onClick={() => {
                    setSelectedCoin(market.coin);
                    setLimitPriceInput('');
                  }}
                >
                  {market.coin}-PERP
                </Button>
              );
            })}
          </div>
        </div>

        {marketsQuery.isError ? (
          <Callout variant="error">
            Could not load Hyperliquid markets. Check network connectivity and retry.
          </Callout>
        ) : null}

        {activeMarket !== null ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Mark Price
                </div>
                <div className="font-mono text-base font-semibold mt-0.5">
                  {formatHyperliquidUsdPrice(activeMarket.markPx, activeMarket.szDecimals)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  24h Change
                </div>
                <div
                  className={`font-mono text-base font-semibold mt-0.5 ${
                    activeMarket.change24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {activeMarket.change24hPct >= 0 ? '+' : ''}
                  {activeMarket.change24hPct.toFixed(2)}%
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Funding (1h / APR)
                </div>
                <div className="font-mono text-sm font-semibold mt-0.5">
                  {(activeMarket.fundingRateHourly * 100).toFixed(4)}% /{' '}
                  {activeMarket.fundingRateAnnualizedPct.toFixed(1)}%
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Open Interest
                </div>
                <div className="font-mono text-base font-semibold mt-0.5">
                  {formatCompactUsd(activeMarket.openInterestUsd)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  24h Volume
                </div>
                <div className="font-mono text-base font-semibold mt-0.5">
                  {formatCompactUsd(activeMarket.volume24hUsd)}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Max Leverage
                </div>
                <div className="font-mono text-base font-semibold mt-0.5">
                  {activeMarket.maxLeverage}x
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-8">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="font-mono text-sm uppercase tracking-wider">
                {selectedCoin}-PERP · Heikin Ashi
              </CardTitle>
              <div className="flex gap-1">
                {INTERVALS.map((iv) => (
                  <Button
                    key={iv}
                    size="sm"
                    variant={interval === iv ? 'primary' : 'ghost'}
                    className="h-7 px-2 font-mono text-xs"
                    onClick={() => setInterval(iv)}
                  >
                    {iv}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              <CandleChartBody
                isLoading={candlesQuery.isPending}
                isError={candlesQuery.isError}
                onRetry={() => void candlesQuery.refetch()}
                candles={candlesQuery.data ?? []}
                interval={interval}
                title={`Hyperliquid ${selectedCoin}-PERP (${interval})`}
              />
            </CardContent>
          </Card>

          <div className="space-y-4 lg:col-span-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="font-mono text-sm uppercase tracking-wider">
                  {isPaperMode ? 'Order Ticket (Paper Demo)' : 'Order Ticket (EIP-712 Preview)'}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {isPaperMode ? (
                  <p
                    role="status"
                    className="rounded border border-warning/40 bg-warning/10 px-2 py-1.5 text-center text-xs font-semibold text-warning"
                  >
                    {PAPER_BANNER_TEXT}
                  </p>
                ) : null}
                {isPaperMode && paperResetNotice ? (
                  <Callout variant="warning">
                    Saved paper account could not be read, so it was reset to $100,000.
                  </Callout>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant={side === 'buy' ? 'primary' : 'outline'}
                    onClick={() => setSide('buy')}
                  >
                    Long / Buy
                  </Button>
                  <Button
                    size="sm"
                    variant={side === 'sell' ? 'danger' : 'outline'}
                    onClick={() => setSide('sell')}
                  >
                    Short / Sell
                  </Button>
                </div>

                {isPaperMode ? (
                  <HyperliquidPaperControls
                    orderType={orderType}
                    leverage={effectiveLeverage}
                    leveragePresets={LEVERAGE_PRESETS}
                    maxLeverage={activeMarket?.maxLeverage ?? 20}
                    onSelectOrderType={setOrderType}
                    onSelectLeverage={setLeverage}
                  />
                ) : null}

                {!isPaperMode || orderType === 'limit' ? (
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground" htmlFor="hl-limit-price">
                      Limit Price (USD)
                    </label>
                    <Input
                      id="hl-limit-price"
                      type="number"
                      step="any"
                      value={limitPriceInput}
                      placeholder={activeMarket ? String(activeMarket.markPx) : '0.00'}
                      onChange={(e) => setLimitPriceInput(e.target.value)}
                      className="font-mono"
                    />
                    {limitPriceState.error !== null ? (
                      <p className="text-[11px] text-rose-400">{limitPriceState.error}</p>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground" htmlFor="hl-size">
                    Size ({selectedCoin})
                  </label>
                  <Input
                    id="hl-size"
                    type="number"
                    step="any"
                    value={sizeInput}
                    onChange={(e) => setSizeInput(e.target.value)}
                    className="font-mono"
                  />
                  {sizeError !== null ? (
                    <p className="text-[11px] text-rose-400">{sizeError}</p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    {(['Gtc', 'Ioc', 'Alo'] as const).map((mode) => (
                      <Button
                        key={mode}
                        size="sm"
                        variant={tif === mode ? 'secondary' : 'ghost'}
                        className="h-7 px-2 font-mono text-xs"
                        onClick={() => setTif(mode)}
                      >
                        {mode.toUpperCase()}
                      </Button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    variant={reduceOnly ? 'secondary' : 'ghost'}
                    className="h-7 px-2 font-mono text-xs"
                    onClick={() => setReduceOnly((prev) => !prev)}
                  >
                    {reduceOnly ? 'Reduce-Only: ON' : 'Reduce-Only: OFF'}
                  </Button>
                </div>

                <div className="space-y-1 border-t pt-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Est. Notional</span>
                    <span className="font-mono font-semibold">
                      {notionalUsd > 0 ? formatFiat(notionalUsd, 'usd') : '-'}
                    </span>
                  </div>
                  {isPaperMode ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          Est. Margin ({effectiveLeverage}x)
                        </span>
                        <span className="font-mono">
                          {ticketMetrics.initialMarginUsd > 0
                            ? formatFiat(ticketMetrics.initialMarginUsd, 'usd')
                            : '-'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Est. Liq. Price</span>
                        <span className="font-mono text-amber-400">
                          {ticketMetrics.estLiquidationPx !== null
                            ? formatFiat(ticketMetrics.estLiquidationPx, 'usd')
                            : '-'}
                        </span>
                      </div>
                    </>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 border-t pt-2">
                  <span className="text-xs text-muted-foreground">Mode</span>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant={executionMode === 'paper' ? 'primary' : 'ghost'}
                      className="h-7 px-2 font-mono text-xs"
                      onClick={() => {
                        setExecutionMode('paper');
                        setOrderStatus(null);
                      }}
                    >
                      Paper Demo
                    </Button>
                    <Button
                      size="sm"
                      variant={executionMode === 'testnet' ? 'secondary' : 'ghost'}
                      className="h-7 px-2 font-mono text-xs"
                      onClick={() => {
                        setExecutionMode('testnet');
                        setOrderStatus(null);
                      }}
                    >
                      Testnet
                    </Button>
                    <Button
                      size="sm"
                      variant={executionMode === 'mainnet' ? 'danger' : 'ghost'}
                      className="h-7 px-2 font-mono text-xs"
                      onClick={() => {
                        setExecutionMode('mainnet');
                        setOrderStatus(null);
                      }}
                    >
                      Mainnet
                    </Button>
                  </div>
                </div>

                {isPaperMode ? (
                  <Button
                    size="sm"
                    variant={side === 'buy' ? 'primary' : 'danger'}
                    className="w-full font-mono text-xs uppercase"
                    disabled={
                      activeMarket === null ||
                      resolvedSize <= 0 ||
                      (orderType === 'limit' && !limitPriceState.valid)
                    }
                    onClick={handleSubmitPaperOrder}
                  >
                    {`Submit Paper ${side === 'buy' ? 'Long' : 'Short'} (${orderType})`}
                  </Button>
                ) : connectedSigner === null ? (
                  <Button
                    size="sm"
                    variant="primary"
                    className="w-full font-mono text-xs uppercase"
                    onClick={() => void handleConnectSigner()}
                  >
                    Connect EVM Wallet to Sign
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant={side === 'buy' ? 'primary' : 'danger'}
                    className="w-full font-mono text-xs uppercase"
                    disabled={orderPreview === null || submitting}
                    onClick={() => void handleSignAndSubmit()}
                  >
                    {submitting
                      ? 'Waiting for EIP-712 signature…'
                      : `Sign & Submit ${side === 'buy' ? 'Long' : 'Short'} (${isTestnet ? 'Testnet' : 'Mainnet'})`}
                  </Button>
                )}

                {isLiveMode &&
                connectedSigner !== null &&
                configuredBuilder !== null &&
                !builderFeeQuery.isFetching &&
                !builderApproved ? (
                  <HyperliquidBuilderApproval
                    maxFeeRate={configuredBuilder.maxFeeRate}
                    approving={approvingBuilder}
                    onApprove={() => void handleApproveBuilderFee()}
                  />
                ) : null}

                {orderStatus !== null && orderStatus.mode === executionMode ? (
                  <Callout variant={orderStatus.kind === 'ok' ? 'info' : 'error'}>
                    {orderStatus.message}
                  </Callout>
                ) : null}

                {isPaperMode && paperRoundingChanged && paperRounding?.ok === true ? (
                  <p className="text-xs" data-testid="paper-rounded-order">
                    {paperRounding.limitPx === undefined
                      ? `Submits ${paperRounding.size} ${selectedCoin}`
                      : `Submits ${paperRounding.size} ${selectedCoin} at $${paperRounding.limitPx}`}
                    , rounded to Hyperliquid&apos;s size and price rules.
                  </p>
                ) : null}

                {isLiveMode && roundedOrder !== null ? (
                  <p className="text-xs" data-testid="rounded-order">
                    Sends {roundedOrder.s} {selectedCoin} at ${roundedOrder.p}, rounded to
                    Hyperliquid&apos;s size and price rules.
                  </p>
                ) : null}
                {isLiveMode && orderPreviewState.error !== null ? (
                  <p className="text-[11px] text-rose-400">{orderPreviewState.error}</p>
                ) : null}

                {isLiveMode && orderPreview !== null ? (
                  <div className="rounded border bg-muted/40 p-2.5">
                    <div className="text-[11px] font-mono uppercase text-muted-foreground mb-1">
                      Canonical Hyperliquid L1 Action
                    </div>
                    <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed">
                      {JSON.stringify(orderPreview, null, 2)}
                    </pre>
                  </div>
                ) : null}

                {isLiveMode ? (
                  <p className="text-[11px] text-muted-foreground">
                    Orders are signed in the Stackr extension and sent straight to Hyperliquid.
                    MetaMask and some other wallets refuse Hyperliquid order signatures. Keys stay
                    in your wallet.
                  </p>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="font-mono text-sm uppercase tracking-wider">
                  L2 Order Book · {selectedCoin}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 font-mono text-xs">
                {bookQuery.data ? (
                  <>
                    <div className="flex justify-between text-[11px] text-muted-foreground">
                      <span>Price (USD)</span>
                      <span>Size ({selectedCoin})</span>
                    </div>
                    <div className="space-y-0.5">
                      {bookQuery.data.asks
                        .slice(0, 6)
                        .reverse()
                        .map((level) => (
                          <button
                            key={`ask-${level.price}`}
                            type="button"
                            onClick={() => {
                              setOrderType('limit');
                              setLimitPriceInput(String(level.price));
                            }}
                            className="flex w-full justify-between rounded px-1 py-0.5 text-rose-400 transition-colors hover:bg-muted/60 cursor-pointer"
                            title={`Fill limit price ${level.price}`}
                          >
                            <span>
                              {formatHyperliquidUsdPrice(level.price, bookSzDecimals, bookDecimals)}
                            </span>
                            <span>{level.size.toFixed(4)}</span>
                          </button>
                        ))}
                    </div>
                    <div className="border-y py-1 text-center text-[11px] text-muted-foreground">
                      Spread: {formatOrderBookSpread(bookQuery.data.spread, bookDecimals)}
                    </div>
                    <div className="space-y-0.5">
                      {bookQuery.data.bids.slice(0, 6).map((level) => (
                        <button
                          key={`bid-${level.price}`}
                          type="button"
                          onClick={() => {
                            setOrderType('limit');
                            setLimitPriceInput(String(level.price));
                          }}
                          className="flex w-full justify-between rounded px-1 py-0.5 text-emerald-400 transition-colors hover:bg-muted/60 cursor-pointer"
                          title={`Fill limit price ${level.price}`}
                        >
                          <span>
                            {formatHyperliquidUsdPrice(level.price, bookSzDecimals, bookDecimals)}
                          </span>
                          <span>{level.size.toFixed(4)}</span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-muted-foreground">Loading live book…</p>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {isPaperMode ? (
          <HyperliquidPaperPanel
            summary={paperSummary}
            openOrders={paperState.openOrders}
            fills={paperState.fills}
            onClosePosition={handleClosePaperPosition}
            onCancelOrder={handleCancelPaperOrder}
            onResetAccount={handleResetPaperAccount}
          />
        ) : null}

        {isLiveMode ? (
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="font-mono text-sm uppercase tracking-wider">
                  Hyperliquid Perp Positions & Margin Monitor
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Inspect equity, withdrawable USDC, and liquidation prices for any EVM address.
                </p>
              </div>
              <div className="w-full sm:w-96">
                <Input
                  value={accountAddressInput}
                  onChange={(e) => setAccountAddressInput(e.target.value)}
                  placeholder={firstEthAddress || '0x… EVM address'}
                  className="font-mono text-xs"
                  aria-label="Hyperliquid EVM account address"
                />
              </div>
            </CardHeader>
            <CardContent>
              {!isValidEthAddress ? (
                <p className="text-xs text-muted-foreground">
                  Add an Ethereum wallet to your portfolio or paste a 0x address above to view live
                  Hyperliquid positions, open orders, and liquidation prices.
                </p>
              ) : (
                <div className="space-y-6">
                  {accountQuery.isPending ? (
                    <p className="text-xs text-muted-foreground">Loading Hyperliquid account…</p>
                  ) : accountQuery.isError ? (
                    <Callout variant="error">Could not fetch Hyperliquid account state.</Callout>
                  ) : accountQuery.data ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="rounded border p-3">
                          <div className="text-[11px] uppercase text-muted-foreground">
                            Account Value
                          </div>
                          <div className="font-mono text-sm font-semibold mt-0.5">
                            {formatFiat(accountQuery.data.accountValueUsd, 'usd')}
                          </div>
                        </div>
                        <div className="rounded border p-3">
                          <div className="text-[11px] uppercase text-muted-foreground">
                            Withdrawable
                          </div>
                          <div className="font-mono text-sm font-semibold mt-0.5">
                            {formatFiat(accountQuery.data.withdrawableUsd, 'usd')}
                          </div>
                        </div>
                        <div className="rounded border p-3">
                          <div className="text-[11px] uppercase text-muted-foreground">
                            Margin Used
                          </div>
                          <div className="font-mono text-sm font-semibold mt-0.5">
                            {formatFiat(accountQuery.data.totalMarginUsedUsd, 'usd')}
                          </div>
                        </div>
                        <div className="rounded border p-3">
                          <div className="text-[11px] uppercase text-muted-foreground">
                            Total Notional
                          </div>
                          <div className="font-mono text-sm font-semibold mt-0.5">
                            {formatFiat(accountQuery.data.totalNtlPosUsd, 'usd')}
                          </div>
                        </div>
                      </div>

                      {accountQuery.data.positions.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          No open Hyperliquid perp positions on this address.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left font-mono text-xs">
                            <thead>
                              <tr className="border-b text-muted-foreground">
                                <th className="py-2 pr-3">Market</th>
                                <th className="py-2 pr-3">Side</th>
                                <th className="py-2 pr-3">Size</th>
                                <th className="py-2 pr-3">Entry</th>
                                <th className="py-2 pr-3">Liq. Price</th>
                                <th className="py-2 text-right">Unrealized PnL</th>
                              </tr>
                            </thead>
                            <tbody>
                              {accountQuery.data.positions.map((pos) => (
                                <tr key={pos.coin} className="border-b last:border-0">
                                  <td className="py-2 pr-3 font-semibold">
                                    {pos.coin} ({pos.leverageValue}x {pos.leverageType})
                                  </td>
                                  <td
                                    className={`py-2 pr-3 uppercase ${
                                      pos.side === 'long' ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {pos.side}
                                  </td>
                                  <td className="py-2 pr-3">{pos.size}</td>
                                  <td className="py-2 pr-3">{formatFiat(pos.entryPx, 'usd')}</td>
                                  <td className="py-2 pr-3 text-amber-400">
                                    {pos.liquidationPx !== null
                                      ? formatFiat(pos.liquidationPx, 'usd')
                                      : '—'}
                                  </td>
                                  <td
                                    className={`py-2 text-right ${
                                      pos.unrealizedPnlUsd >= 0
                                        ? 'text-emerald-400'
                                        : 'text-rose-400'
                                    }`}
                                  >
                                    {pos.unrealizedPnlUsd >= 0 ? '+' : ''}
                                    {formatFiat(pos.unrealizedPnlUsd, 'usd')} (
                                    {pos.returnOnEquityPct.toFixed(1)}%)
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  ) : null}

                  <div className="space-y-3 border-t pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-mono text-xs font-semibold uppercase tracking-wider">
                        Open Orders
                      </h3>
                      {openOrdersQuery.data !== undefined ? (
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {openOrdersQuery.data.length} open
                        </span>
                      ) : null}
                    </div>

                    {cancelStatus !== null && cancelStatus.mode === executionMode ? (
                      <Callout variant={cancelStatus.kind === 'ok' ? 'info' : 'error'}>
                        {cancelStatus.message}
                      </Callout>
                    ) : null}

                    {openOrdersQuery.isPending ? (
                      <p className="text-xs text-muted-foreground">Loading open orders…</p>
                    ) : openOrdersQuery.isError ? (
                      <Callout variant="error">Could not fetch Hyperliquid open orders.</Callout>
                    ) : (openOrdersQuery.data ?? []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No open Hyperliquid limit orders on this address.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left font-mono text-xs">
                          <thead>
                            <tr className="border-b text-muted-foreground">
                              <th className="py-2 pr-3">Market</th>
                              <th className="py-2 pr-3">Side</th>
                              <th className="py-2 pr-3">Limit Price</th>
                              <th className="py-2 pr-3">Size</th>
                              {showLiveCancel ? <th className="py-2 text-right">Action</th> : null}
                            </tr>
                          </thead>
                          <tbody>
                            {(openOrdersQuery.data ?? []).map((order) => (
                              <tr key={order.oid} className="border-b last:border-0">
                                <td className="py-2 pr-3 font-semibold">{order.coin}-PERP</td>
                                <td
                                  className={`py-2 pr-3 uppercase ${
                                    order.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {order.side}
                                </td>
                                <td className="py-2 pr-3">{formatFiat(order.limitPx, 'usd')}</td>
                                <td className="py-2 pr-3">
                                  {order.size}
                                  {order.origSize !== order.size ? ` / ${order.origSize}` : ''}
                                </td>
                                {showLiveCancel ? (
                                  <td className="py-2 text-right">
                                    <Button
                                      size="sm"
                                      variant="danger"
                                      className="h-7 px-2 font-mono text-xs"
                                      disabled={cancellingOid !== null}
                                      onClick={() => void handleCancelOrder(order)}
                                    >
                                      {cancellingOid === order.oid ? 'Cancelling…' : 'Cancel'}
                                    </Button>
                                  </td>
                                ) : null}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}
      </main>
    </div>
  );
}
