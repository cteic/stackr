import { describe, expect, it } from 'vitest';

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
      maintenanceMarginFraction: 0.01,
    });
    expect(long.notionalUsd).toBeCloseTo(10_000, 6);
    expect(long.initialMarginUsd).toBeCloseTo(2_000, 6);
    expect(long.estLiquidationPx).toBeCloseTo(81_000, 4);

    const short = computeOrderTicketMetrics({
      price: 100_000,
      size: 0.1,
      leverage: 5,
      side: 'sell',
      maintenanceMarginFraction: 0.01,
    });
    expect(short.estLiquidationPx).toBeCloseTo(119_000, 4);
  });
});
