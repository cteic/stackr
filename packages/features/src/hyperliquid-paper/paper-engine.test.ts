import { describe, expect, it } from 'vitest';

import {
  cancelPaperOrder,
  closePaperPosition,
  createInitialPaperAccount,
  derivePaperAccountSummary,
  parsePaperAccountState,
  parsePaperAccountStateResult,
  placePaperOrder,
  roundPaperOrderInput,
  tickPaperAccount,
} from './paper-engine.js';

describe('headless Hyperliquid paper trading engine', () => {
  it('opens a leveraged long, tracks live unrealized PnL, and closes with realized profit', () => {
    const start = createInitialPaperAccount(100_000);
    const placed = placePaperOrder(
      start,
      { coin: 'BTC', szDecimals: 5, side: 'buy', orderType: 'market', size: 0.5, leverage: 5 },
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
      {
        coin: 'ETH',
        szDecimals: 4,
        side: 'buy',
        orderType: 'limit',
        size: 2,
        limitPx: 3_000,
        leverage: 2,
      },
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
      { coin: 'SOL', szDecimals: 2, side: 'buy', orderType: 'market', size: 100, leverage: 10 },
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
        { coin: 'BTC', szDecimals: 5, side: 'buy', orderType: 'market', size: 1, leverage: 5 },
        100_000
      ).ok
    ).toBe(false);
    expect(
      placePaperOrder(
        start,
        {
          coin: 'BTC',
          szDecimals: 5,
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

  it('tracks opening fees, combined leverage, IOC/ALO policies, close mark validation, and post-fill liquidation', () => {
    // 1. Opening + closing fees balance realizedPnlUsd with cash delta.
    const start = createInitialPaperAccount(100_000);
    const open = placePaperOrder(
      start,
      { coin: 'BTC', szDecimals: 5, side: 'buy', orderType: 'market', size: 1, leverage: 5 },
      100_000
    );
    if (!open.ok || open.status !== 'filled') throw new Error('expected fill');
    expect(open.state.realizedPnlUsd).toBeCloseTo(-35, 6);
    const close = closePaperPosition(open.state, 'BTC', 100_000);
    if (!close.ok) throw new Error('expected close');
    expect(close.state.realizedPnlUsd).toBeCloseTo(-70, 6);
    expect(close.state.cashBalanceUsd - start.startingEquityUsd).toBeCloseTo(
      close.state.realizedPnlUsd,
      6
    );

    // 2. Adding to a position at different leverage computes effective combined leverage.
    const leg1 = placePaperOrder(
      start,
      { coin: 'SOL', szDecimals: 2, side: 'buy', orderType: 'market', size: 1, leverage: 5 },
      100
    );
    if (!leg1.ok || leg1.status !== 'filled') throw new Error('expected leg1');
    const leg2 = placePaperOrder(
      leg1.state,
      { coin: 'SOL', szDecimals: 2, side: 'buy', orderType: 'market', size: 1, leverage: 20 },
      100
    );
    if (!leg2.ok || leg2.status !== 'filled') throw new Error('expected leg2');
    // Total notional $200, total margin $20 + $5 = $25 -> effective leverage 8x.
    expect(leg2.state.positions[0]?.leverage).toBeCloseTo(8, 4);

    // 3. IOC rejects non-marketable limit; ALO rejects marketable limit.
    expect(
      placePaperOrder(
        start,
        {
          coin: 'BTC',
          szDecimals: 5,
          side: 'buy',
          orderType: 'limit',
          size: 0.1,
          limitPx: 90_000,
          leverage: 5,
          tif: 'Ioc',
        },
        100_000
      ).ok
    ).toBe(false);
    expect(
      placePaperOrder(
        start,
        {
          coin: 'BTC',
          szDecimals: 5,
          side: 'buy',
          orderType: 'limit',
          size: 0.1,
          limitPx: 105_000,
          leverage: 5,
          tif: 'Alo',
        },
        100_000
      ).ok
    ).toBe(false);

    // 4. closePaperPosition rejects non-positive mark prices.
    expect(closePaperPosition(leg1.state, 'SOL', 0).ok).toBe(false);

    // 5. Resting order admission accounts for maker fee headroom.
    expect(
      placePaperOrder(
        createInitialPaperAccount(100_000),
        {
          coin: 'BTC',
          szDecimals: 5,
          side: 'buy',
          orderType: 'limit',
          size: 1,
          limitPx: 100_000,
          leverage: 1,
        },
        105_000
      ).ok
    ).toBe(false);

    // 6. Liquidation loss policy matches cash delta exactly.
    const liqOpen = placePaperOrder(
      createInitialPaperAccount(10_000),
      { coin: 'SOL', szDecimals: 2, side: 'buy', orderType: 'market', size: 100, leverage: 10 },
      200
    );
    if (!liqOpen.ok || liqOpen.status !== 'filled') throw new Error('expected liqOpen');
    const afterLiq = tickPaperAccount(liqOpen.state, new Map([['SOL', 175]]));
    expect(afterLiq.cashBalanceUsd - 10_000).toBeCloseTo(afterLiq.realizedPnlUsd, 6);

    // 7. Resting order that fills and is already past liquidation on the same tick liquidates immediately.
    const rested = placePaperOrder(
      createInitialPaperAccount(10_000),
      {
        coin: 'SOL',
        szDecimals: 2,
        side: 'buy',
        orderType: 'limit',
        size: 100,
        limitPx: 200,
        leverage: 10,
      },
      210
    );
    if (!rested.ok || rested.status !== 'resting') throw new Error('expected resting');
    const gappedDown = tickPaperAccount(rested.state, new Map([['SOL', 150]]));
    expect(gappedDown.positions).toEqual([]);
    expect(gappedDown.fills[0]?.kind).toBe('liquidation');
  });

  describe('release fixes', () => {
    const T0 = '2026-12-16T12:00:00.000Z';

    function openLong(size: number, leverage: number, markPx: number) {
      const placed = placePaperOrder(
        createInitialPaperAccount(100_000),
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'buy',
          orderType: 'market',
          size,
          leverage,
          maxLeverage: 25,
        },
        markPx,
        T0
      );
      if (!placed.ok || placed.status !== 'filled') throw new Error('expected fill');
      return placed.state;
    }

    it('flips a long into a short when a sell is larger than the position', () => {
      const long = openLong(1, 5, 2_000);
      const flipped = placePaperOrder(
        long,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'sell',
          orderType: 'market',
          size: 3,
          leverage: 5,
          maxLeverage: 25,
        },
        2_000,
        T0
      );
      if (!flipped.ok) throw new Error(flipped.error);
      expect(flipped.state.positions).toEqual([
        expect.objectContaining({ coin: 'ETH', side: 'short', size: 2, entryPx: 2_000 }),
      ]);
      expect(flipped.state.positions[0]?.marginUsd).toBeCloseTo(800, 6);
    });

    it('partially closes a position and keeps the rest with its margin share', () => {
      const long = openLong(2, 4, 2_000);
      const reduced = placePaperOrder(
        long,
        { coin: 'ETH', szDecimals: 4, side: 'sell', orderType: 'market', size: 0.5, leverage: 4 },
        2_200,
        T0
      );
      if (!reduced.ok || reduced.status !== 'filled') throw new Error('expected fill');
      expect(reduced.state.positions[0]).toMatchObject({ side: 'long', size: 1.5 });
      expect(reduced.state.positions[0]?.marginUsd).toBeCloseTo(750, 6);
      // +$100 price PnL on 0.5 ETH, less the 3.5 bp taker fee on $1,100.
      expect(reduced.fill.realizedPnlUsd).toBeCloseTo(100 - 1_100 * 0.00035, 6);
    });

    it('caps a reduce-only order at the open position size', () => {
      const long = openLong(1, 5, 2_000);
      const capped = placePaperOrder(
        long,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'sell',
          orderType: 'market',
          size: 5,
          leverage: 5,
          reduceOnly: true,
        },
        2_000,
        T0
      );
      if (!capped.ok || capped.status !== 'filled') throw new Error('expected fill');
      expect(capped.fill.size).toBe(1);
      expect(capped.state.positions).toHaveLength(0);
    });

    it('records a resting order that cannot fill for margin as a visible cancelled entry', () => {
      const start = createInitialPaperAccount(1_000);
      const rested = placePaperOrder(
        start,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'buy',
          orderType: 'limit',
          size: 1,
          limitPx: 1_900,
          leverage: 2,
        },
        2_000,
        T0
      );
      if (!rested.ok || rested.status !== 'resting') throw new Error('expected resting');
      // Cash is spent elsewhere before the limit price is reached.
      const drained = { ...rested.state, cashBalanceUsd: 10 };
      const ticked = tickPaperAccount(drained, new Map([['ETH', 1_850]]), T0);

      expect(ticked.openOrders).toHaveLength(0);
      expect(ticked.positions).toHaveLength(0);
      expect(ticked.fills[0]).toMatchObject({
        kind: 'cancelled',
        coin: 'ETH',
        size: 1,
        price: 1_900,
        realizedPnlUsd: 0,
        note: 'cancelled: insufficient margin',
      });
      expect(ticked.cashBalanceUsd).toBe(10);
    });

    it('flags a position with no mark price as stale instead of showing a silent zero', () => {
      const long = openLong(1, 5, 2_000);
      const summary = derivePaperAccountSummary(long, new Map());
      expect(summary.positions[0]).toMatchObject({ markUnavailable: true, unrealizedPnlUsd: 0 });
      expect(summary.markPricesStale).toBe(true);
      expect(summary.markUnavailableCoins).toEqual(['ETH']);

      const live = derivePaperAccountSummary(long, new Map([['ETH', 2_100]]));
      expect(live.markPricesStale).toBe(false);
      expect(live.positions[0]?.markUnavailable).toBe(false);
    });

    it('uses the asset maintenance margin of 1 / (2 x max leverage)', () => {
      // 1 ETH at $2,000, 5x: $400 margin. Max 25x: 2% maintenance = $40.
      const long = openLong(1, 5, 2_000);
      const [position] = long.positions;
      if (position === undefined) throw new Error('expected position');
      expect(position.maxLeverage).toBe(25);
      const view = derivePaperAccountSummary(long, new Map([['ETH', 2_000]])).positions[0];
      expect(view?.liquidationPx).toBeCloseTo(2_000 - 360, 6);
    });

    it('stores cash to the cent and clamps saved negative cash to zero without a reset', () => {
      const long = openLong(0.333, 3, 1_234.567);
      expect(Math.round(long.cashBalanceUsd * 100)).toBe(long.cashBalanceUsd * 100);

      const negative = JSON.stringify({ ...long, cashBalanceUsd: -0.53 });
      const parsed = parsePaperAccountStateResult(negative);
      expect(parsed.reset).toBe(false);
      expect(parsed.state.cashBalanceUsd).toBe(0);
      expect(parsed.state.positions).toEqual(long.positions);
    });

    it('keeps maxLeverage when adding to a position', () => {
      const long = openLong(1, 5, 2_000);
      const added = placePaperOrder(
        long,
        { coin: 'ETH', szDecimals: 4, side: 'buy', orderType: 'market', size: 1, leverage: 5 },
        2_100,
        T0
      );
      if (!added.ok || added.status !== 'filled') throw new Error('expected fill');
      expect(added.state.positions[0]).toMatchObject({ size: 2, maxLeverage: 25 });
    });

    it('lets the fee take only the cash that is left when a loss wipes the margin', () => {
      // $400 margin at 5x; closing at $1,500 loses the whole margin.
      const long = { ...openLong(1, 5, 2_000), cashBalanceUsd: 0 };
      const closed = placePaperOrder(
        long,
        { coin: 'ETH', szDecimals: 4, side: 'sell', orderType: 'market', size: 1, leverage: 5 },
        1_500,
        T0
      );
      if (!closed.ok || closed.status !== 'filled') throw new Error('expected fill');
      expect(closed.state.cashBalanceUsd).toBe(0);
      expect(closed.fill.feeUsd).toBe(0);
      expect(closed.fill.realizedPnlUsd).toBeCloseTo(-400, 6);

      const reloaded = parsePaperAccountStateResult(JSON.stringify(closed.state));
      expect(reloaded.reset).toBe(false);
      expect(reloaded.state.fills).toHaveLength(closed.state.fills.length);
    });

    it('says when stored state was unreadable and had to be reset', () => {
      expect(parsePaperAccountStateResult(null).reset).toBe(false);
      expect(parsePaperAccountStateResult('{"version":2}')).toMatchObject({ reset: true });
      expect(parsePaperAccountState('not json').cashBalanceUsd).toBe(100_000);
    });
  });

  describe('exchange order rules', () => {
    const T0 = '2026-12-20T09:00:00.000Z';
    const start = createInitialPaperAccount(100_000);

    it('rejects a size with more decimals than szDecimals and names the rounded size', () => {
      const outcome = placePaperOrder(
        start,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'buy',
          orderType: 'market',
          size: 0.12345,
          leverage: 5,
        },
        3_000,
        T0
      );
      expect(outcome).toMatchObject({ ok: false, reason: 'size-decimals' });
      if (outcome.ok) throw new Error('expected rejection');
      expect(outcome.error).toBe(
        'Size 0.12345 has too many decimals: ETH allows at most 4 decimals. Try 0.1234.'
      );
    });

    it('rejects a fractional size on a whole-unit market and a size below one step', () => {
      const whole = placePaperOrder(
        start,
        { coin: 'DOGE', szDecimals: 0, side: 'buy', orderType: 'market', size: 100.5, leverage: 5 },
        0.2,
        T0
      );
      expect(whole).toMatchObject({ ok: false, reason: 'size-decimals' });
      if (whole.ok) throw new Error('expected rejection');
      expect(whole.error).toContain('whole numbers only');

      const tiny = placePaperOrder(
        start,
        {
          coin: 'BTC',
          szDecimals: 5,
          side: 'buy',
          orderType: 'market',
          size: 0.000001,
          leverage: 5,
        },
        100_000,
        T0
      );
      expect(tiny).toMatchObject({ ok: false, reason: 'size-decimals' });
    });

    it('rejects a limit price with more than 5 significant figures', () => {
      const outcome = placePaperOrder(
        start,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'buy',
          orderType: 'limit',
          size: 1,
          limitPx: 2_999.55,
          leverage: 5,
        },
        3_000,
        T0
      );
      expect(outcome).toMatchObject({ ok: false, reason: 'price-tick' });
      if (outcome.ok) throw new Error('expected rejection');
      expect(outcome.error).toContain('Try 2999.6');
    });

    it('rejects a limit price with more than 6 - szDecimals decimals', () => {
      // 2 size decimals leave 4 price decimals: 0.012345 has 5 significant
      // figures but 6 decimals.
      const outcome = placePaperOrder(
        start,
        {
          coin: 'XYZ',
          szDecimals: 2,
          side: 'buy',
          orderType: 'limit',
          size: 1_000,
          limitPx: 0.012345,
          leverage: 5,
        },
        0.02,
        T0
      );
      expect(outcome).toMatchObject({ ok: false, reason: 'price-tick' });
      if (outcome.ok) throw new Error('expected rejection');
      expect(outcome.error).toContain('at most 4 decimals');
    });

    it('accepts an integer limit price of any length and a price on the tick', () => {
      const integer = placePaperOrder(
        start,
        {
          coin: 'BTC',
          szDecimals: 5,
          side: 'buy',
          orderType: 'limit',
          size: 0.001,
          limitPx: 123_456,
          leverage: 5,
        },
        130_000,
        T0
      );
      expect(integer).toMatchObject({ ok: true, status: 'resting' });

      const onTick = placePaperOrder(
        start,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'buy',
          orderType: 'limit',
          size: 1,
          limitPx: 2_999.5,
          leverage: 5,
        },
        3_000,
        T0
      );
      expect(onTick).toMatchObject({ ok: true, status: 'resting' });
    });

    it('rejects an order under the $10 minimum value', () => {
      const market = placePaperOrder(
        start,
        { coin: 'ETH', szDecimals: 4, side: 'buy', orderType: 'market', size: 0.003, leverage: 5 },
        3_000,
        T0
      );
      expect(market).toMatchObject({ ok: false, reason: 'min-notional' });
      if (market.ok) throw new Error('expected rejection');
      expect(market.error).toBe('Order value $9.00 is below the $10 minimum. Increase the size.');

      // A limit order is valued at its limit price, not the mark.
      const limit = placePaperOrder(
        start,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'buy',
          orderType: 'limit',
          size: 0.004,
          limitPx: 2_000,
          leverage: 5,
        },
        3_000,
        T0
      );
      expect(limit).toMatchObject({ ok: false, reason: 'min-notional' });

      const atMinimum = placePaperOrder(
        start,
        { coin: 'BTC', szDecimals: 5, side: 'buy', orderType: 'market', size: 0.0001, leverage: 5 },
        100_000,
        T0
      );
      expect(atMinimum).toMatchObject({ ok: true, status: 'filled' });
    });

    it('lets a reduce-only order that closes the whole position under $10 through', () => {
      const open = placePaperOrder(
        start,
        { coin: 'ETH', szDecimals: 4, side: 'buy', orderType: 'market', size: 0.005, leverage: 5 },
        3_000,
        T0
      );
      if (!open.ok) throw new Error(open.error);

      // The mark falls, so the whole position is now worth $7.50.
      const partial = placePaperOrder(
        open.state,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'sell',
          orderType: 'market',
          size: 0.002,
          leverage: 5,
          reduceOnly: true,
        },
        1_500,
        T0
      );
      expect(partial).toMatchObject({ ok: false, reason: 'min-notional' });

      const notReduceOnly = placePaperOrder(
        open.state,
        { coin: 'ETH', szDecimals: 4, side: 'sell', orderType: 'market', size: 0.005, leverage: 5 },
        1_500,
        T0
      );
      expect(notReduceOnly).toMatchObject({ ok: false, reason: 'min-notional' });

      const close = placePaperOrder(
        open.state,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'sell',
          orderType: 'market',
          size: 0.005,
          leverage: 5,
          reduceOnly: true,
        },
        1_500,
        T0
      );
      expect(close).toMatchObject({ ok: true, status: 'filled' });
      if (!close.ok) throw new Error('expected fill');
      expect(close.state.positions).toEqual([]);
    });

    it('treats a position built from several fills as closed by its on-step size', () => {
      const buy = (state: typeof start, size: number) =>
        placePaperOrder(
          state,
          { coin: 'SOL', szDecimals: 2, side: 'buy', orderType: 'market', size, leverage: 5 },
          150,
          T0
        );
      const first = buy(start, 0.1);
      if (!first.ok) throw new Error(first.error);
      const second = buy(first.state, 0.2);
      if (!second.ok) throw new Error(second.error);

      // 0.1 + 0.2 is stored as 0.30000000000000004; at $30 the whole position is worth $9.
      const close = placePaperOrder(
        second.state,
        {
          coin: 'SOL',
          szDecimals: 2,
          side: 'sell',
          orderType: 'market',
          size: 0.3,
          leverage: 5,
          reduceOnly: true,
        },
        30,
        T0
      );
      expect(close).toMatchObject({ ok: true, status: 'filled' });
    });

    it('rounds ticket input the way the live order builder does', () => {
      expect(roundPaperOrderInput({ size: 0.12345, limitPx: 2_999.55, szDecimals: 4 })).toEqual({
        ok: true,
        size: 0.1234,
        limitPx: 2_999.6,
      });
      expect(roundPaperOrderInput({ size: 100.9, szDecimals: 0 })).toEqual({ ok: true, size: 100 });
      expect(roundPaperOrderInput({ size: 0.000001, szDecimals: 5 })).toMatchObject({ ok: false });

      const rounded = roundPaperOrderInput({ size: 0.12345, limitPx: 2_999.55, szDecimals: 4 });
      if (!rounded.ok) throw new Error(rounded.error);
      const outcome = placePaperOrder(
        start,
        {
          coin: 'ETH',
          szDecimals: 4,
          side: 'buy',
          orderType: 'limit',
          size: rounded.size,
          limitPx: rounded.limitPx,
          leverage: 5,
        },
        3_000,
        T0
      );
      expect(outcome).toMatchObject({ ok: true, status: 'resting' });
    });
  });
});
