'use client';

import { paperFillAmounts } from '@/lib/paper-fill-display';
import type {
  PaperAccountSummary,
  PaperFill,
  PaperOpenOrder,
  PaperPositionView,
} from '@stackr/features';
import { formatFiat } from '@stackr/services';
import { Badge, Button, Callout, Card, CardContent, CardHeader, CardTitle } from '@stackr/ui';
import type { ReactNode } from 'react';

export interface HyperliquidPaperPanelProps {
  summary: PaperAccountSummary;
  openOrders: readonly PaperOpenOrder[];
  fills: readonly PaperFill[];
  onClosePosition: (coin: string) => void;
  onCancelOrder: (oid: number) => void;
  onResetAccount: () => void;
}

interface PaperMetricsGridProps {
  summary: PaperAccountSummary;
}

function PaperMetricsGrid({ summary }: PaperMetricsGridProps) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div className="rounded border p-3">
        <div className="text-[11px] uppercase text-muted-foreground">Paper Equity</div>
        <div className="font-mono text-sm font-semibold mt-0.5" data-testid="paper-equity">
          {formatFiat(summary.accountValueUsd, 'usd')}
        </div>
      </div>
      <div className="rounded border p-3">
        <div className="text-[11px] uppercase text-muted-foreground">Available Margin</div>
        <div className="font-mono text-sm font-semibold mt-0.5">
          {formatFiat(summary.availableMarginUsd, 'usd')}
        </div>
      </div>
      <div className="rounded border p-3">
        <div className="text-[11px] uppercase text-muted-foreground">Unrealized PnL</div>
        <div
          className={`font-mono text-sm font-semibold mt-0.5 ${
            summary.totalUnrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {summary.totalUnrealizedPnlUsd >= 0 ? '+' : ''}
          {formatFiat(summary.totalUnrealizedPnlUsd, 'usd')}
        </div>
      </div>
      <div className="rounded border p-3">
        <div className="text-[11px] uppercase text-muted-foreground">Realized PnL</div>
        <div
          className={`font-mono text-sm font-semibold mt-0.5 ${
            summary.totalRealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
          }`}
        >
          {summary.totalRealizedPnlUsd >= 0 ? '+' : ''}
          {formatFiat(summary.totalRealizedPnlUsd, 'usd')}
        </div>
      </div>
    </div>
  );
}

interface PaperTableScrollProps {
  label: string;
  children: ReactNode;
}

function PaperTableScroll({ label, children }: PaperTableScrollProps) {
  return (
    <div className="space-y-1">
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label={`${label}, scrolls sideways`}
      >
        {children}
      </div>
      <p className="text-[11px] text-muted-foreground sm:hidden" aria-hidden="true">
        Scroll sideways for more columns
      </p>
    </div>
  );
}

function signedFiat(value: number): string {
  return `${value >= 0 ? '+' : ''}${formatFiat(value, 'usd')}`;
}

interface PaperPositionsTableProps {
  positions: readonly PaperPositionView[];
  onClosePosition: (coin: string) => void;
}

function PaperPositionsTable({ positions, onClosePosition }: PaperPositionsTableProps) {
  return (
    <div className="space-y-2">
      <h3 className="font-mono text-xs font-semibold uppercase tracking-wider">
        Open Paper Positions ({positions.length})
      </h3>
      {positions.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No open paper positions. Place a Market or Limit order above to simulate a trade.
        </p>
      ) : (
        <PaperTableScroll label="Open paper positions">
          <table className="w-full min-w-[40rem] whitespace-nowrap text-left font-mono text-xs">
            <thead>
              <tr className="border-b text-muted-foreground">
                <th className="py-2 pr-3">Market</th>
                <th className="py-2 pr-3">Side</th>
                <th className="py-2 pr-3">Size</th>
                <th className="py-2 pr-3">Entry</th>
                <th className="py-2 pr-3">Mark</th>
                <th className="py-2 pr-3">Liq. Price</th>
                <th className="py-2 pr-3 text-right">Unrealized PnL</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {positions.map((pos) => (
                <tr key={pos.coin} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-semibold">
                    {pos.coin}-PERP ({pos.leverage}x)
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
                  <td className="py-2 pr-3">{formatFiat(pos.markPx, 'usd')}</td>
                  <td className="py-2 pr-3 text-amber-400">
                    {pos.liquidationPx !== null ? formatFiat(pos.liquidationPx, 'usd') : '-'}
                  </td>
                  <td
                    className={`py-2 pr-3 text-right ${
                      pos.unrealizedPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {pos.unrealizedPnlUsd >= 0 ? '+' : ''}
                    {formatFiat(pos.unrealizedPnlUsd, 'usd')} ({pos.roePct.toFixed(1)}%)
                  </td>
                  <td className="py-2 text-right">
                    <Button
                      size="sm"
                      variant="danger"
                      className="h-7 px-2 font-mono text-xs"
                      onClick={() => onClosePosition(pos.coin)}
                    >
                      Close
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PaperTableScroll>
      )}
    </div>
  );
}

interface PaperOrdersTableProps {
  openOrders: readonly PaperOpenOrder[];
  onCancelOrder: (oid: number) => void;
}

function PaperOrdersTable({ openOrders, onCancelOrder }: PaperOrdersTableProps) {
  return (
    <div className="space-y-2 border-t pt-4">
      <h3 className="font-mono text-xs font-semibold uppercase tracking-wider">
        Open Paper Orders ({openOrders.length})
      </h3>
      {openOrders.length === 0 ? (
        <p className="text-xs text-muted-foreground">No resting paper limit orders.</p>
      ) : (
        <PaperTableScroll label="Open paper orders">
          <table className="w-full min-w-[30rem] whitespace-nowrap text-left font-mono text-xs">
            <thead>
              <tr className="border-b text-muted-foreground">
                <th className="py-2 pr-3">Market</th>
                <th className="py-2 pr-3">Side</th>
                <th className="py-2 pr-3">Limit Price</th>
                <th className="py-2 pr-3">Size</th>
                <th className="py-2 pr-3">Leverage</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {openOrders.map((order) => (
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
                  <td className="py-2 pr-3">{order.size}</td>
                  <td className="py-2 pr-3">{order.leverage}x</td>
                  <td className="py-2 text-right">
                    <Button
                      size="sm"
                      variant="danger"
                      className="h-7 px-2 font-mono text-xs"
                      onClick={() => onCancelOrder(order.oid)}
                    >
                      Cancel
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </PaperTableScroll>
      )}
    </div>
  );
}

interface PaperFillsTableProps {
  fills: readonly PaperFill[];
}

function PaperFillsTable({ fills }: PaperFillsTableProps) {
  if (fills.length === 0) return null;
  return (
    <div className="space-y-2 border-t pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-mono text-xs font-semibold uppercase tracking-wider">
          Recent Paper Fills ({fills.length})
        </h3>
        <Badge variant="warning" className="font-mono text-[11px]">
          Simulated
        </Badge>
      </div>
      <PaperTableScroll label="Recent paper fills">
        <table className="w-full min-w-[40rem] whitespace-nowrap text-left font-mono text-xs">
          <caption className="sr-only">Simulated paper fills. No real trades were made.</caption>
          <thead>
            <tr className="border-b text-muted-foreground">
              <th className="py-2 pr-3">Market</th>
              <th className="py-2 pr-3">Type</th>
              <th className="py-2 pr-3">Side</th>
              <th className="py-2 pr-3">Fill Price</th>
              <th className="py-2 pr-3">Size</th>
              <th className="py-2 pr-3 text-right">Fee</th>
              <th className="py-2 text-right">Trade PnL</th>
            </tr>
          </thead>
          <tbody>
            {fills.slice(0, 10).map((fill) => {
              const { feeUsd, tradePnlUsd } = paperFillAmounts(fill);
              let pnlClass = 'text-muted-foreground';
              if (tradePnlUsd !== null) {
                pnlClass = tradePnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400';
              }
              return (
                <tr key={fill.id} className="border-b last:border-0">
                  <td className="py-2 pr-3 font-semibold">{fill.coin}-PERP</td>
                  <td className="py-2 pr-3 text-muted-foreground">
                    <span className="uppercase">{fill.kind}</span>
                    {fill.kind === 'cancelled' && fill.note !== undefined ? (
                      <span className="block text-[11px] normal-case">{fill.note}</span>
                    ) : null}
                  </td>
                  <td
                    className={`py-2 pr-3 uppercase ${
                      fill.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {fill.side}
                  </td>
                  <td className="py-2 pr-3">{formatFiat(fill.price, 'usd')}</td>
                  <td className="py-2 pr-3">{fill.size}</td>
                  <td className="py-2 pr-3 text-right text-muted-foreground">
                    {feeUsd === null ? '-' : formatFiat(feeUsd, 'usd')}
                  </td>
                  <td className={`py-2 text-right ${pnlClass}`}>
                    {tradePnlUsd === null ? '-' : signedFiat(tradePnlUsd)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </PaperTableScroll>
    </div>
  );
}

export function HyperliquidPaperPanel({
  summary,
  openOrders,
  fills,
  onClosePosition,
  onCancelOrder,
  onResetAccount,
}: HyperliquidPaperPanelProps) {
  return (
    <Card role="region" aria-label="Paper trading portfolio">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <CardTitle className="font-mono text-sm uppercase tracking-wider">
              Paper Trading Portfolio
            </CardTitle>
            <Badge variant="info" className="font-mono text-xs">
              Synthetic $100K Demo · No Real Funds
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Simulated Hyperliquid perps priced against live market feeds. Stored locally in this
            browser.
          </p>
        </div>
        <Button size="sm" variant="outline" className="font-mono text-xs" onClick={onResetAccount}>
          Reset $100k Demo
        </Button>
      </CardHeader>

      <CardContent className="space-y-6">
        {summary.markPricesStale ? (
          <Callout variant="warning">
            No live price for {summary.markUnavailableCoins.join(', ')}. Values for{' '}
            {summary.markUnavailableCoins.length === 1
              ? 'this position use'
              : 'these positions use'}{' '}
            the entry price until prices return.
          </Callout>
        ) : null}
        <PaperMetricsGrid summary={summary} />
        <PaperPositionsTable positions={summary.positions} onClosePosition={onClosePosition} />
        <PaperOrdersTable openOrders={openOrders} onCancelOrder={onCancelOrder} />
        <PaperFillsTable fills={fills} />
      </CardContent>
    </Card>
  );
}
