import { describe, expect, it } from 'vitest';

import {
  createInitialPaperAccount,
  derivePaperAccountSummary,
  placePaperOrder,
} from '../hyperliquid-paper/paper-engine.js';
import {
  computeOrderTicketMetrics,
  parsePositiveDecimalInput,
  resolveLimitPriceInput,
} from './order-ticket.js';

describe('shared headless trade-ticket helpers', () => {
  it('defaults to markPx only when limit price input is blank', () => {
    expect(resolveLimitPriceInput('', 95_000)).toEqual({
      valid: true,
      price: 95_000,
      error: null,
    });
    expect(resolveLimitPriceInput('0', 95_000).valid).toBe(false);
    expect(resolveLimitPriceInput('-10', 95_000).valid).toBe(false);
    expect(resolveLimitPriceInput('95000abc', 95_000).valid).toBe(false);
  });

  it('strictly parses positive decimal strings', () => {
    expect(parsePositiveDecimalInput('0.05')).toBe(0.05);
    expect(parsePositiveDecimalInput('.25')).toBe(0.25);
    expect(parsePositiveDecimalInput('0.05xyz')).toBeNull();
    expect(parsePositiveDecimalInput('0')).toBeNull();
  });

  it('computes notional, initial margin, and liquidation price for long and short tickets', () => {
    const long = computeOrderTicketMetrics({
      price: 100_000,
      size: 0.1,
      leverage: 5,
      side: 'buy',
      maxLeverage: 50,
    });
    expect(long.notionalUsd).toBeCloseTo(10_000, 6);
    expect(long.initialMarginUsd).toBeCloseTo(2_000, 6);
    expect(long.estLiquidationPx).toBeCloseTo(81_000, 4);

    const short = computeOrderTicketMetrics({
      price: 100_000,
      size: 0.1,
      leverage: 5,
      side: 'sell',
      maxLeverage: 50,
    });
    expect(short.estLiquidationPx).toBeCloseTo(119_000, 4);
  });

  const parityCases: { side: 'buy' | 'sell'; leverage: number; maxLeverage?: number }[] = [
    { side: 'buy', leverage: 10, maxLeverage: 40 },
    { side: 'sell', leverage: 5, maxLeverage: 20 },
    { side: 'buy', leverage: 3 },
  ];

  it.each(parityCases)(
    'estimates the same liquidation price the paper engine gives a $side market fill at that price',
    ({ side, leverage, maxLeverage }) => {
      const markPx = 47_002;
      const size = 0.25;
      const ticket = computeOrderTicketMetrics({
        price: markPx,
        size,
        leverage,
        side,
        maxLeverage,
      });
      const outcome = placePaperOrder(
        createInitialPaperAccount(),
        { coin: 'BTC', szDecimals: 5, side, orderType: 'market', size, leverage, maxLeverage },
        markPx,
        '2026-12-15T08:00:00.000Z'
      );
      if (!outcome.ok) throw new Error(outcome.error);
      const summary = derivePaperAccountSummary(outcome.state, new Map([['BTC', markPx]]));
      const position = summary.positions[0];
      expect(position?.liquidationPx).not.toBeNull();
      expect(ticket.estLiquidationPx).toBeCloseTo(position?.liquidationPx ?? Number.NaN, 6);
    }
  );
});
