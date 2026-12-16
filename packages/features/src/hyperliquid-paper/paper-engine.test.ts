import { describe, expect, it } from 'vitest';

import {
  cancelPaperOrder,
  closePaperPosition,
  createInitialPaperAccount,
  derivePaperAccountSummary,
  parsePaperAccountState,
  placePaperOrder,
  tickPaperAccount,
} from './paper-engine.js';

describe('headless Hyperliquid paper trading engine', () => {
  it('opens a leveraged long, tracks live unrealized PnL, and closes with realized profit', () => {
    const start = createInitialPaperAccount(100_000);
    const placed = placePaperOrder(
      start,
      { coin: 'BTC', side: 'buy', orderType: 'market', size: 0.5, leverage: 5 },
      100_000,
      '2026-12-16T12:00:00.000Z'
    );

    expect(placed.ok).toBe(true);
    if (!placed.ok || placed.status !== 'filled') throw new Error('expected fill');

    // Notional $50k at 5x -> $10k margin + $17.50 taker fee
    expect(placed.state.positions).toHaveLength(1);
    expect(placed.state.cashBalanceUsd).toBeCloseTo(100_000 - 10_000 - 17.5, 4);

    // Mark moves up to $104,000 -> +$2,000 unrealized PnL (+20% ROE on $10k margin)
    const summary = derivePaperAccountSummary(placed.state, new Map([['BTC', 104_000]]));
    expect(summary.totalUnrealizedPnlUsd).toBeCloseTo(2_000, 4);
    expect(summary.positions[0]?.roePct).toBeCloseTo(20, 4);
    expect(summary.positions[0]?.liquidationPx).toBeLessThan(100_000);

    // Close at $104,000
    const closed = closePaperPosition(placed.state, 'BTC', 104_000, '2026-12-16T12:05:00.000Z');
    expect(closed.ok).toBe(true);
    if (!closed.ok) throw new Error('expected close');
    expect(closed.state.positions).toEqual([]);
    expect(closed.state.realizedPnlUsd).toBeGreaterThan(1_950);
    expect(closed.state.cashBalanceUsd).toBeGreaterThan(101_950);
  });

  it('rests non-marketable limit orders, matches them on tick, and supports cancel', () => {
    const start = createInitialPaperAccount(50_000);
    const placed = placePaperOrder(
      start,
      { coin: 'ETH', side: 'buy', orderType: 'limit', size: 2, limitPx: 3_000, leverage: 2 },
      3_200,
      '2026-12-16T12:00:00.000Z'
    );

    expect(placed.ok).toBe(true);
    if (!placed.ok || placed.status !== 'resting') throw new Error('expected resting order');
    expect(placed.state.openOrders).toHaveLength(1);

    // Cancel works cleanly
    const cancelled = cancelPaperOrder(placed.state, placed.order.oid);
    expect(cancelled.openOrders).toHaveLength(0);

    // Tick at $2,950 fills the resting order at its limit price $3,000
    const ticked = tickPaperAccount(
      placed.state,
      new Map([['ETH', 2_950]]),
      '2026-12-16T12:01:00.000Z'
    );
    expect(ticked.openOrders).toHaveLength(0);
    expect(ticked.positions).toHaveLength(1);
    expect(ticked.positions[0]?.entryPx).toBe(3_000);
  });

  it('liquidates positions automatically when live mark crosses liquidation price', () => {
    const start = createInitialPaperAccount(10_000);
    const placed = placePaperOrder(
      start,
      { coin: 'SOL', side: 'buy', orderType: 'market', size: 100, leverage: 10 },
      200,
      '2026-12-16T12:00:00.000Z'
    );
    if (!placed.ok || placed.status !== 'filled') throw new Error('expected fill');

    const afterCrash = tickPaperAccount(
      placed.state,
      new Map([['SOL', 175]]),
      '2026-12-16T12:02:00.000Z'
    );
    expect(afterCrash.positions).toEqual([]);
    expect(afterCrash.fills[0]?.kind).toBe('liquidation');
  });

  it('rejects insufficient margin and invalid reduce-only orders, and round-trips JSON safely', () => {
    const start = createInitialPaperAccount(1_000);
    expect(
      placePaperOrder(
        start,
        { coin: 'BTC', side: 'buy', orderType: 'market', size: 1, leverage: 5 },
        100_000
      ).ok
    ).toBe(false);
    expect(
      placePaperOrder(
        start,
        {
          coin: 'BTC',
          side: 'sell',
          orderType: 'market',
          size: 0.01,
          leverage: 2,
          reduceOnly: true,
        },
        100_000
      ).ok
    ).toBe(false);

    const serialized = JSON.stringify(start);
    expect(parsePaperAccountState(serialized)).toEqual(start);
    expect(parsePaperAccountState('corrupt-json').startingEquityUsd).toBe(100_000);
  });
});
