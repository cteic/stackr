import { describe, expect, it } from 'vitest';

import { buildAllocationSegments, holdingClassTotals } from './allocation';

const noHoldings = { cash: 0, stocks: 0, tokenized: 0, gold: 0, assets: 0 };

describe('buildAllocationSegments', () => {
  it('fills 100% across crypto, cash, gold, stocks, tokenized and other assets', () => {
    const segments = buildAllocationSegments(
      [
        { chain: 'btc', fiatValue: 500 },
        { chain: 'eth', fiatValue: 200 },
      ],
      { cash: 150, stocks: 50, tokenized: 40, gold: 50, assets: 10 }
    );
    const total = segments.reduce((sum, segment) => sum + segment.percentage, 0);
    expect(total).toBeCloseTo(100, 6);
    expect(segments.map((segment) => segment.label)).toEqual([
      'BTC',
      'ETH',
      'Cash',
      'Stocks',
      'Gold',
      'Tokenized stocks',
      'Other assets',
    ]);
    expect(segments.find((segment) => segment.key === 'cash')?.percentage).toBeCloseTo(15, 6);
  });

  it('leaves out empty classes', () => {
    const segments = buildAllocationSegments([{ chain: 'sol', fiatValue: 10 }], {
      ...noHoldings,
      gold: 10,
    });
    expect(segments.map((segment) => segment.key)).toEqual(['sol', 'gold']);
    expect(segments[0]?.percentage).toBe(50);
  });

  it('returns nothing when the total is zero', () => {
    expect(buildAllocationSegments([], noHoldings)).toEqual([]);
  });

  it('splits tokenized stocks out of plain stocks', () => {
    expect(
      holdingClassTotals({
        cash: 1,
        gold: 2,
        assets: 3,
        stocks: [
          { symbol: 'VTx', fiatValue: 40 },
          { symbol: 'AAPL', fiatValue: 60 },
        ],
      })
    ).toEqual({ cash: 1, stocks: 60, tokenized: 40, gold: 2, assets: 3 });
  });
});
