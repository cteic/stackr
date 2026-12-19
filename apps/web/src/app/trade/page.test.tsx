import type * as HyperliquidWalletModule from '@/lib/hyperliquid-wallet';
import type * as ServicesModule from '@stackr/services';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TradePage from './page';

const SIGNER = '0xAbCdEf0000000000000000000000000000000001';

const mocks = vi.hoisted(() => ({
  signAndSubmit: vi.fn(async (): Promise<{ status: 'ok' | 'err'; response: object }> => ({
    status: 'ok',
    response: {},
  })),
  approveBuilder: vi.fn(async (): Promise<{ status: 'ok' | 'err'; response: object }> => ({
    status: 'ok',
    response: {},
  })),
  fetchAccount: vi.fn(async (address: string) => ({
    address,
    accountValueUsd: 1_000,
    totalMarginUsedUsd: 0,
    totalNtlPosUsd: 0,
    withdrawableUsd: 1_000,
    positions: [],
  })),
  fetchOpenOrders: vi.fn(async (): Promise<ServicesModule.HyperliquidOpenOrder[]> => [
    {
      oid: 7,
      coin: 'BTC',
      side: 'buy',
      limitPx: 90_000,
      size: 0.1,
      origSize: 0.1,
      timestamp: 1,
    },
  ]),
}));

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/market-candle-view', () => ({ CandleChartBody: () => null }));

vi.mock('@/lib/hyperliquid-wallet', async (importOriginal) => {
  const actual = await importOriginal<typeof HyperliquidWalletModule>();
  return {
    ...actual,
    resolveInjectedEvmProvider: () => ({ request: vi.fn(async () => null) }),
    connectInjectedEvmAccount: async () => SIGNER,
    subscribeEvmAccountChanges: () => () => {},
    resolveConfiguredHyperliquidBuilder: () => ({
      config: { b: '0x1111111111111111111111111111111111111111', f: 50 },
      maxFeeRate: '0.05%',
    }),
    signAndSubmitHyperliquidAction: mocks.signAndSubmit,
    signAndApproveHyperliquidBuilderFee: mocks.approveBuilder,
  };
});

vi.mock('@stackr/services', async (importOriginal) => {
  const actual = await importOriginal<typeof ServicesModule>();
  return {
    ...actual,
    fetchHyperliquidMarkets: async () => [
      {
        assetIndex: 0,
        coin: 'BTC',
        maxLeverage: 50,
        szDecimals: 5,
        markPx: 100_000,
        midPx: 100_000,
        prevDayPx: 98_000,
        change24hPct: 2,
        fundingRateHourly: 0.00001,
        fundingRateAnnualizedPct: 8,
        openInterestBase: 1,
        openInterestUsd: 1,
        volume24hUsd: 1,
      },
    ],
    fetchHyperliquidCandles: async () => [],
    fetchHyperliquidOrderBook: async () => ({
      coin: 'BTC',
      bids: [],
      asks: [],
      bestBid: null,
      bestAsk: null,
      spread: null,
      midPrice: null,
      updatedAt: '2026-01-01T00:00:00Z',
    }),
    fetchHyperliquidAccount: mocks.fetchAccount,
    fetchHyperliquidOpenOrders: mocks.fetchOpenOrders,
  };
});

function renderTradePage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TradePage />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  mocks.signAndSubmit.mockClear();
  mocks.approveBuilder.mockClear();
  mocks.fetchAccount.mockClear();
  mocks.fetchOpenOrders.mockClear();
});

afterEach(() => {
  cleanup();
});

describe('TradePage paper mode isolation', () => {
  it('hides live signer controls, L1 action preview, EIP-712 copy, and live monitor in paper mode', async () => {
    renderTradePage();

    await screen.findByText('Paper Trading Portfolio');

    // Initial Paper Demo state must show simulated banner and never leak live controls or copy.
    expect(screen.getByRole('status').textContent).toMatch(/Simulated/i);
    expect(screen.queryByText('Canonical Hyperliquid L1 Action')).toBeNull();
    expect(screen.queryByText(/submits directly to Hyperliquid/i)).toBeNull();
    expect(screen.queryByText('Hyperliquid Perp Positions & Margin Monitor')).toBeNull();
    expect(mocks.fetchAccount).not.toHaveBeenCalled();
    expect(mocks.fetchOpenOrders).not.toHaveBeenCalled();

    // Connect a live signer in Testnet mode, verify live controls appear there.
    fireEvent.click(screen.getByRole('button', { name: 'Testnet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Connect EVM Wallet to Sign' }));
    expect(
      await screen.findByRole('button', { name: /Approve Optional Builder Fee/i })
    ).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByText('Canonical Hyperliquid L1 Action')).toBeTruthy();
    expect(screen.getByText('Hyperliquid Perp Positions & Margin Monitor')).toBeTruthy();

    // Switch back to Paper Demo with signer still connected: all live controls must disappear.
    fireEvent.click(screen.getByRole('button', { name: 'Paper Demo' }));
    await screen.findByText('Paper Trading Portfolio');

    expect(screen.queryByRole('button', { name: /Approve Optional Builder Fee/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByText('Canonical Hyperliquid L1 Action')).toBeNull();
    expect(screen.queryByText(/submits directly to Hyperliquid/i)).toBeNull();
    expect(screen.queryByText('Hyperliquid Perp Positions & Margin Monitor')).toBeNull();

    // Submitting a paper order stays strictly local and never invokes live signing.
    fireEvent.click(screen.getByRole('button', { name: 'Submit Paper Long (market)' }));
    expect(await screen.findByText(/Paper BUY filled/i)).toBeTruthy();
    expect(mocks.signAndSubmit).not.toHaveBeenCalled();
    expect(mocks.approveBuilder).not.toHaveBeenCalled();
  });

  it('skips stale live status writes and refetches if mode switches to Paper Demo during signing', async () => {
    let resolveSubmit: ((value: { status: 'ok' | 'err'; response: object }) => void) | undefined;
    mocks.signAndSubmit.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSubmit = resolve;
        })
    );

    renderTradePage();
    await screen.findByText('Paper Trading Portfolio');

    fireEvent.click(screen.getByRole('button', { name: 'Testnet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Connect EVM Wallet to Sign' }));
    const submitBtn = await screen.findByRole('button', {
      name: /Sign & Submit Long \(Testnet\)/i,
    });

    mocks.fetchAccount.mockClear();
    mocks.fetchOpenOrders.mockClear();

    fireEvent.click(submitBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Paper Demo' }));
    await screen.findByText('Paper Trading Portfolio');

    await act(async () => {
      resolveSubmit?.({ status: 'ok', response: {} });
    });

    expect(screen.queryByText(/Order accepted on Hyperliquid Testnet/i)).toBeNull();
    expect(mocks.fetchAccount).not.toHaveBeenCalled();
    expect(mocks.fetchOpenOrders).not.toHaveBeenCalled();
  });
});
