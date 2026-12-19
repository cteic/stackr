import { createInitialPaperAccount, derivePaperAccountSummary } from '@stackr/features';
import type { PaperFill } from '@stackr/features';
import { cleanup, render, screen, within } from '@testing-library/react';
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

  it('marks fills as simulated and shows an opening fee as a fee, not as PnL', () => {
    renderPanel(new Map([['SOL', 160]]), [
      {
        id: 'f2',
        coin: 'BTC',
        side: 'buy',
        kind: 'market',
        price: 46_806,
        size: 0.25,
        feeUsd: 4.1,
        realizedPnlUsd: -4.1,
        timestamp: '2026-01-01T00:00:00Z',
      },
    ]);
    expect(screen.getByText('Simulated')).toBeTruthy();
    const table = screen.getByRole('table', { name: /Simulated paper fills/ });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent);
    expect(headers).toEqual(['Market', 'Type', 'Side', 'Fill Price', 'Size', 'Fee', 'Trade PnL']);
    const cells = within(table)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(-2)).toEqual(['$4.10', '-']);
    expect(within(table).queryByText('-$4.10')).toBeNull();
  });

  it('puts every paper table in a keyboard-scrollable region for narrow screens', () => {
    renderPanel(new Map([['SOL', 160]]));
    const region = screen.getByRole('region', { name: 'Open paper positions, scrolls sideways' });
    expect(region.getAttribute('tabindex')).toBe('0');
    expect(within(region).getByRole('table').className).toContain('min-w-');
    expect(screen.getByText('Scroll sideways for more columns')).toBeTruthy();
  });
});
