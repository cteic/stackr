import { createInitialPaperAccount, derivePaperAccountSummary } from '@stackr/features';
import type { PaperFill } from '@stackr/features';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { HyperliquidPaperPanel } from './hyperliquid-paper-panel';

const noop = () => {};

function renderPanel(markPrices: ReadonlyMap<string, number>, fills: PaperFill[] = []) {
  const state = {
    ...createInitialPaperAccount(),
    positions: [
      {
        coin: 'SOL',
        side: 'long' as const,
        size: 2,
        entryPx: 150,
        marginUsd: 60,
        leverage: 5,
      },
    ],
  };
  render(
    <HyperliquidPaperPanel
      summary={derivePaperAccountSummary(state, markPrices)}
      openOrders={[]}
      fills={fills}
      onClosePosition={noop}
      onCancelOrder={noop}
      onResetAccount={noop}
    />
  );
}

afterEach(() => cleanup());

describe('HyperliquidPaperPanel', () => {
  it('warns when a position has no live price', () => {
    renderPanel(new Map());
    expect(screen.getByText(/No live price for SOL\./)).toBeTruthy();
  });

  it('shows no stale notice when every position has a live price', () => {
    renderPanel(new Map([['SOL', 160]]));
    expect(screen.queryByText(/No live price/)).toBeNull();
  });

  it('shows why a resting order was cancelled', () => {
    renderPanel(new Map([['SOL', 160]]), [
      {
        id: 'f1',
        coin: 'BTC',
        side: 'buy',
        kind: 'cancelled',
        price: 95_000,
        size: 0.1,
        feeUsd: 0,
        realizedPnlUsd: 0,
        timestamp: '2026-01-01T00:00:00Z',
        note: 'cancelled: insufficient margin',
      },
    ]);
    expect(screen.getByText('cancelled: insufficient margin')).toBeTruthy();
  });
});
