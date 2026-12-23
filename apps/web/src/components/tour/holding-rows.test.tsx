import type { TourHolding } from '@/lib/tour/tour-model';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HoldingRows } from './holding-rows';

vi.mock('@/lib/tour/use-tour-market', () => ({
  useTourHistory: () => ({ history: null, status: 'failed' }),
}));

function holding(asset: 'btc' | 'stx', changePercent: number | null): TourHolding {
  return {
    asset,
    name: asset === 'btc' ? 'Bitcoin' : 'Stacks',
    ticker: asset.toUpperCase(),
    amount: '1',
    fiat: '1',
    changePercent,
    shareBps: 5000,
  };
}

function sparklineStroke(name: string): string | null {
  const row = screen.getByRole('link', { name: new RegExp(name) });
  return row.querySelector('svg path')?.getAttribute('stroke') ?? null;
}

afterEach(cleanup);

describe('HoldingRows sparkline colour', () => {
  it('draws an unknown change in a neutral colour, not as a rise', () => {
    render(<HoldingRows holdings={[holding('btc', null)]} />);

    expect(sparklineStroke('Bitcoin')).toBe('var(--color-muted-foreground)');
  });

  it('keeps a real zero as non-negative and a fall as a fall', () => {
    render(<HoldingRows holdings={[holding('btc', 0), holding('stx', -1.5)]} />);

    expect(sparklineStroke('Bitcoin')).toBe('var(--color-success)');
    expect(sparklineStroke('Stacks')).toBe('var(--color-destructive)');
  });
});
