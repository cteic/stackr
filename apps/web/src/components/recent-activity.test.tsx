import { DEMO_ETH_ADDRESS } from '@/lib/demo-portfolio';
import type { Activity, Wallet } from '@stackr/models';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecentActivity } from './recent-activity';

const WALLET: Wallet = {
  id: '11111111-1111-1111-1111-111111111111',
  label: 'Demo · vitalik.eth',
  chain: 'eth',
  address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA9604',
  createdAt: '2026-06-11T10:00:00.000Z',
};

const ACTIVITY: Activity = {
  hash: '0xabc',
  chain: 'eth',
  type: 'receive',
  amount: '1.5',
  counterparty: '0xdef',
  timestamp: '2026-06-11T10:00:00.000Z',
  confirmed: true,
  source: 'eth',
  wallet: WALLET.address,
  direction: 'incoming',
  category: 'transfer',
};

const mockUseActivityState = vi.fn();

vi.mock('@/lib/controllers/activity-controller-provider', () => ({
  useActivityState: () => mockUseActivityState(),
}));

afterEach(() => {
  cleanup();
  mockUseActivityState.mockReset();
});

describe('RecentActivity', () => {
  it('does not present an incomplete Bitcoin transfer as a send or receive', () => {
    const incomplete: Activity = {
      ...ACTIVITY,
      chain: 'btc',
      source: 'btc',
      type: 'unknown',
      amount: null,
      direction: 'unknown',
      category: 'unknown',
    };
    mockUseActivityState.mockReturnValue({ items: [incomplete], status: 'ready' });

    render(<RecentActivity wallets={[WALLET]} />);

    const row = screen.getByRole('link');
    expect(row.textContent).toContain('Direction unavailable');
    expect(row.textContent).toContain('Amount unavailable');
    expect(row.textContent).not.toMatch(/Sent|Received|0 BTC/);
  });
});

describe('RecentActivity row links', () => {
  const BTC_TXID = '540dc188aade3a05e385d73ba750177cd61783df09f24fd962957c2633c040ed';
  const BTC_ACTIVITY: Activity = {
    ...ACTIVITY,
    hash: BTC_TXID,
    chain: 'btc',
    source: 'btc',
    wallet: 'bc1q86pk0d43vatt8hzcrj265spxk4khxutrzyg72x',
  };

  it('opens a Bitcoin row on the in-app transaction page, in the same tab', () => {
    mockUseActivityState.mockReturnValue({ items: [BTC_ACTIVITY], status: 'ready' });

    render(<RecentActivity wallets={[WALLET]} />);

    const row = screen.getByRole('link');
    expect(row.getAttribute('href')).toBe(`/tx/btc/${BTC_TXID}`);
    expect(row.getAttribute('target')).toBeNull();
  });

  it('keeps other chains on their external explorer', () => {
    mockUseActivityState.mockReturnValue({ items: [ACTIVITY], status: 'ready' });

    render(<RecentActivity wallets={[WALLET]} />);

    const row = screen.getByRole('link');
    expect(row.getAttribute('href')).toBe('https://etherscan.io/tx/0xabc');
    expect(row.getAttribute('target')).toBe('_blank');
  });

  it('shows demo wallet activity as plain rows marked Demo, without explorer links', () => {
    mockUseActivityState.mockReturnValue({ items: [], status: 'ready' });
    const demoWallet: Wallet = { ...WALLET, address: DEMO_ETH_ADDRESS };

    render(<RecentActivity wallets={[demoWallet]} />);

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getAllByText('Demo').length).toBeGreaterThan(0);
  });
});
