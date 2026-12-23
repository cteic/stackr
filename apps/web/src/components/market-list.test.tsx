import type { ChartAsset } from '@/lib/chart-assets';
import type { Price } from '@stackr/models';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { MarketList } from './market-list';

const mockPrices = vi.fn<() => Price[] | undefined>(() => undefined);

vi.mock('@stackr/queries', () => ({
  usePrices: () => ({ data: mockPrices() }),
}));

const OPTIONS: ChartAsset[] = [
  { kind: 'crypto', chain: 'btc', label: 'Bitcoin' },
  { kind: 'crypto', chain: 'eth', label: 'Ethereum' },
];

function quote(chain: Price['chain'], change24h: number, change24hMissing?: true): Price {
  return {
    chain,
    usdPrice: 100,
    fiatPrice: 100,
    currency: 'usd',
    change24h,
    ...(change24hMissing ? { change24hMissing } : {}),
    updatedAt: '2026-12-23T00:00:00.000Z',
  };
}

afterEach(cleanup);

it('shows no change for a missing 24h change, and +0.00% for a real zero', () => {
  mockPrices.mockReturnValue([quote('btc', 0, true), quote('eth', 0)]);
  render(<MarketList options={OPTIONS} selectedId="" currency="usd" onSelect={() => {}} />);

  const bitcoin = screen.getByRole('button', { name: /Bitcoin/ });
  const ethereum = screen.getByRole('button', { name: /Ethereum/ });
  expect(bitcoin.textContent).not.toContain('0.00%');
  expect(bitcoin.textContent).toContain('24h change unavailable');
  expect(ethereum.textContent).toContain('+0.00%');
});
