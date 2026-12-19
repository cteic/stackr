import type { PaperFill } from '@stackr/features';
import { describe, expect, it } from 'vitest';

import { paperFillAmounts } from './paper-fill-display';

function fill(overrides: Partial<PaperFill>): PaperFill {
  return {
    id: 'f1',
    coin: 'BTC',
    side: 'buy',
    kind: 'market',
    price: 46_806,
    size: 0.25,
    feeUsd: 4.1,
    realizedPnlUsd: -4.1,
    timestamp: '2026-12-19T00:00:00Z',
    ...overrides,
  };
}

describe('paperFillAmounts', () => {
  it('shows an opening fill fee as a fee, not as trade PnL', () => {
    expect(paperFillAmounts(fill({}))).toEqual({ feeUsd: 4.1, tradePnlUsd: null });
  });

  it('separates the price PnL of a close from its fee', () => {
    const amounts = paperFillAmounts(
      fill({ kind: 'close', side: 'sell', feeUsd: 4.1, realizedPnlUsd: 95.9 })
    );
    expect(amounts.feeUsd).toBe(4.1);
    expect(amounts.tradePnlUsd).toBeCloseTo(100);
  });

  it('shows a break-even close as zero trade PnL', () => {
    expect(paperFillAmounts(fill({ kind: 'close', side: 'sell' }))).toEqual({
      feeUsd: 4.1,
      tradePnlUsd: 0,
    });
  });

  it('shows a liquidation loss with no fee', () => {
    expect(
      paperFillAmounts(fill({ kind: 'liquidation', feeUsd: 4.1, realizedPnlUsd: -1_170 }))
    ).toEqual({ feeUsd: null, tradePnlUsd: -1_170 });
  });

  it('shows nothing for a cancelled order', () => {
    expect(paperFillAmounts(fill({ kind: 'cancelled', feeUsd: 0, realizedPnlUsd: 0 }))).toEqual({
      feeUsd: null,
      tradePnlUsd: null,
    });
  });
});
