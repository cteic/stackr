'use client';

import type { OrderBook } from '@stackr/models';
import { formatUsd } from '@stackr/services';
import { Badge, Card } from '@stackr/ui';
import { useState, type ReactNode } from 'react';

interface OrderbookProps {
  orderbook: OrderBook;
  synthetic?: boolean;
  /**
   * Drawn inside a cockpit module, which carries the title and badge. On a
   * wide screen it fills the module: asks and bids each take half, showing
   * as many levels as fit around the spread.
   */
  embedded?: boolean;
}

export function SyntheticDataBadge() {
  return <Badge variant="warning">Synthetic data</Badge>;
}

/** Levels shown on each side, and the most an embedded book shows on a wide screen. */
const LEVELS = 15;
const FILL_LEVELS = 25;

/** Fewer resting levels than this on either side reads as a thin book. */
const THIN_BOOK_LEVELS = 3;

export function isThinOrderBook(orderbook: Pick<OrderBook, 'bids' | 'asks'>): boolean {
  return orderbook.bids.length < THIN_BOOK_LEVELS || orderbook.asks.length < THIN_BOOK_LEVELS;
}

export function ThinOrderBookNote() {
  return (
    <p role="note" className="text-xs text-muted-foreground">
      Thin order book: the venue has few resting orders right now.
    </p>
  );
}

interface EmptySideProps {
  side: 'bid' | 'ask';
}

function EmptySide({ side }: EmptySideProps) {
  return (
    <div className="px-3 py-1 font-mono text-xs text-muted-foreground">
      {side === 'ask' ? 'No asks right now' : 'No bids right now'}
    </div>
  );
}

interface FrameProps {
  embedded: boolean;
  children: ReactNode;
}

/** A card of its own, or a plain box that fills the module it sits in. */
function Frame({ embedded, children }: FrameProps) {
  if (embedded) {
    return <div className="xl:flex xl:h-full xl:min-h-0 xl:flex-col">{children}</div>;
  }
  return <Card className="overflow-hidden">{children}</Card>;
}

export function Orderbook({ orderbook, synthetic = false, embedded = false }: OrderbookProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredSide, setHoveredSide] = useState<'bid' | 'ask' | null>(null);

  const maxCumulative = Math.max(
    orderbook.bids[orderbook.bids.length - 1]?.cumulativeAmount ?? 0,
    orderbook.asks[orderbook.asks.length - 1]?.cumulativeAmount ?? 0
  );

  const levels = embedded ? FILL_LEVELS : LEVELS;
  const displayBids = orderbook.bids.slice(0, levels);
  const displayAsks = orderbook.asks.slice(0, levels);
  const thin = isThinOrderBook(orderbook);
  // Levels past the usual count show only where an embedded book has the room.
  const extraLevel = (index: number) => (index >= LEVELS ? 'hidden xl:grid' : 'grid');
  const half = embedded ? 'xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:overflow-hidden' : '';

  return (
    <Frame embedded={embedded}>
      {!embedded && (
        <div className="flex items-center justify-between gap-2 p-3 text-sm font-semibold border-b">
          <span>Order Book · {orderbook.pair}</span>
          {synthetic && <SyntheticDataBadge />}
        </div>
      )}
      {/* In a module the badge sits under the title bar, which is too narrow for both. */}
      {embedded && synthetic && (
        <div className="border-b px-3 py-1.5">
          <SyntheticDataBadge />
        </div>
      )}
      {thin && !synthetic && (
        <div className="border-b px-3 py-2">
          <ThinOrderBookNote />
        </div>
      )}

      <div className="grid grid-cols-3 px-3 py-1 text-xs text-muted-foreground border-b">
        <span>Price (USD)</span>
        <span className="text-right">Amount</span>
        <span className="text-right">Total</span>
      </div>

      {/* Asks (reversed so lowest ask is at bottom) */}
      <div className={`${half} xl:justify-end`}>
        {displayAsks.length === 0 && <EmptySide side="ask" />}
        {[...displayAsks].reverse().map((order, i) => {
          const fillPct = (order.cumulativeAmount / maxCumulative) * 100;
          const isHovered = hoveredSide === 'ask' && hoveredIndex === i;
          return (
            <div
              key={`ask-${i}`}
              className={`${extraLevel(displayAsks.length - 1 - i)} shrink-0 grid-cols-3 px-3 py-0.5 relative cursor-pointer font-mono text-xs transition-colors ${isHovered ? 'bg-destructive/8' : ''}`}
              onMouseEnter={() => {
                setHoveredIndex(i);
                setHoveredSide('ask');
              }}
              onMouseLeave={() => {
                setHoveredIndex(null);
                setHoveredSide(null);
              }}
            >
              <div
                className="absolute right-0 top-0 bottom-0 pointer-events-none bg-destructive/6"
                style={{ width: `${fillPct}%` }}
              />
              <span className="text-destructive">{formatUsd(order.price)}</span>
              <span className="text-right">{order.amount.toFixed(4)}</span>
              <span className="text-right">{order.cumulativeAmount.toFixed(4)}</span>
            </div>
          );
        })}
      </div>

      {/* Spread indicator */}
      {orderbook.bids.length > 0 && orderbook.asks.length > 0 && (
        <div className="text-center py-1 text-xs text-muted-foreground border-y bg-muted/30">
          Spread: {formatUsd(orderbook.asks[0].price - orderbook.bids[0].price)} (
          {(
            ((orderbook.asks[0].price - orderbook.bids[0].price) / orderbook.asks[0].price) *
            100
          ).toFixed(3)}
          %)
        </div>
      )}

      {/* Bids */}
      <div className={half}>
        {displayBids.length === 0 && <EmptySide side="bid" />}
        {displayBids.map((order, i) => {
          const fillPct = (order.cumulativeAmount / maxCumulative) * 100;
          const isHovered = hoveredSide === 'bid' && hoveredIndex === i;
          return (
            <div
              key={`bid-${i}`}
              className={`${extraLevel(i)} shrink-0 grid-cols-3 px-3 py-0.5 relative cursor-pointer font-mono text-xs transition-colors ${isHovered ? 'bg-success/8' : ''}`}
              onMouseEnter={() => {
                setHoveredIndex(i);
                setHoveredSide('bid');
              }}
              onMouseLeave={() => {
                setHoveredIndex(null);
                setHoveredSide(null);
              }}
            >
              <div
                className="absolute right-0 top-0 bottom-0 pointer-events-none bg-success/6"
                style={{ width: `${fillPct}%` }}
              />
              <span className="text-success">{formatUsd(order.price)}</span>
              <span className="text-right">{order.amount.toFixed(4)}</span>
              <span className="text-right">{order.cumulativeAmount.toFixed(4)}</span>
            </div>
          );
        })}
      </div>
    </Frame>
  );
}
