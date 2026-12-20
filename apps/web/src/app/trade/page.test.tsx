import type * as HyperliquidWalletModule from '@/lib/hyperliquid-wallet';
import { createInitialPaperAccount } from '@stackr/features';
import type * as ServicesModule from '@stackr/services';
import { formatFiat, formatHyperliquidPrice, formatHyperliquidSize } from '@stackr/services';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TradePage from './page';

const SIGNER = '0xAbCdEf0000000000000000000000000000000001';
const PAPER_STORAGE_KEY = 'stackr.hyperliquid.paper.v1';

const builderFee = vi.hoisted(() => ({
  value: 0,
  lookup: vi.fn((_user: string, _builder: string, _options: object) => {}),
}));

const wallet = vi.hoisted(() => ({
  request: vi.fn(async () => null),
  signAndSubmit: vi.fn(async (_params: object): Promise<{ status: string; response: object }> => ({
    status: 'ok',
    response: {},
  })),
  approveBuilder: vi.fn(async (_params: object) => ({ status: 'ok', response: {} })),
}));

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/market-candle-view', () => ({ CandleChartBody: () => null }));

vi.mock('@/lib/hyperliquid-wallet', async (importOriginal) => {
  const actual = await importOriginal<typeof HyperliquidWalletModule>();
  return {
    ...actual,
    resolveInjectedEvmProvider: () => ({ request: wallet.request }),
    connectInjectedEvmAccount: async () => SIGNER,
    subscribeEvmAccountChanges: () => () => {},
    resolveConfiguredHyperliquidBuilder: () => ({
      config: { b: '0x1111111111111111111111111111111111111111', f: 50 },
      maxFeeRate: '0.05%',
    }),
    signAndSubmitHyperliquidAction: wallet.signAndSubmit,
    signAndApproveHyperliquidBuilderFee: wallet.approveBuilder,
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
    fetchHyperliquidAccount: async (address: string) => ({
      address,
      accountValueUsd: 1_000,
      totalMarginUsedUsd: 0,
      totalNtlPosUsd: 0,
      withdrawableUsd: 1_000,
      positions: [],
    }),
    fetchHyperliquidMaxBuilderFee: async (user: string, builder: string, options: object) => {
      builderFee.lookup(user, builder, options);
      return builderFee.value;
    },
    fetchHyperliquidOpenOrders: async () => [
      {
        oid: 7,
        coin: 'BTC',
        side: 'buy',
        limitPx: 90_000,
        size: 0.1,
        origSize: 0.1,
        timestamp: 1,
      },
    ],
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

async function connectSignerInTestnet() {
  fireEvent.click(screen.getByRole('button', { name: 'Testnet' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Connect EVM Wallet to Sign' }));
  await screen.findByRole('button', { name: 'Cancel' });
}

beforeEach(() => {
  localStorage.clear();
  wallet.request.mockClear();
  wallet.signAndSubmit.mockClear();
  wallet.approveBuilder.mockClear();
  builderFee.value = 0;
  builderFee.lookup.mockClear();
});
afterEach(() => cleanup());

describe('TradePage paper mode', () => {
  it('has no live signer controls in paper mode, even with a wallet connected', async () => {
    renderTradePage();
    await connectSignerInTestnet();
    expect(screen.getByRole('button', { name: /Approve Optional Builder Fee/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Paper Demo' }));

    expect(screen.getByText('Simulated: no real funds')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Approve Optional Builder Fee/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Sign & Submit/ })).toBeNull();
    expect(screen.queryByText('Open Orders')).toBeNull();
    expect(screen.queryByLabelText('Hyperliquid EVM account address')).toBeNull();
    expect(screen.queryByText('Canonical Hyperliquid L1 Action')).toBeNull();
    expect(wallet.signAndSubmit).not.toHaveBeenCalled();
    expect(wallet.approveBuilder).not.toHaveBeenCalled();
  });

  it('marks paper fills as paper', async () => {
    renderTradePage();
    const submit = await screen.findByRole('button', { name: 'Submit Paper Long (market)' });
    await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false));
    fireEvent.click(submit);
    expect(await screen.findByText(/^Buy filled: .* \(paper\)$/)).toBeTruthy();
    expect(wallet.signAndSubmit).not.toHaveBeenCalled();
  });

  it('rounds a paper limit order to the exchange rules before it is placed', async () => {
    renderTradePage();
    const submit = await screen.findByRole('button', { name: 'Submit Paper Long (market)' });
    await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Limit' }));
    fireEvent.change(screen.getByLabelText('Limit Price (USD)'), {
      target: { value: '90000.123' },
    });
    fireEvent.change(screen.getByLabelText(/^Size/), { target: { value: '0.123456789' } });

    expect((await screen.findByTestId('paper-rounded-order')).textContent).toBe(
      "Submits 0.12345 BTC at $90000, rounded to Hyperliquid's size and price rules."
    );
    // The estimate uses the rounded order: 0.12345 x $90,000, not the typed values.
    expect(screen.getByText('$11,110.50')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Submit Paper Long (limit)' }));
    expect(
      await screen.findByText('Buy limit order resting: 0.12345 BTC at $90,000.00 (paper)')
    ).toBeTruthy();
  });

  it('shows why the paper engine refused an order under the minimum value', async () => {
    renderTradePage();
    const submit = await screen.findByRole('button', { name: 'Submit Paper Long (market)' });
    await waitFor(() => expect(submit.hasAttribute('disabled')).toBe(false));
    fireEvent.change(screen.getByLabelText(/^Size/), { target: { value: '0.00005' } });
    fireEvent.click(submit);

    expect(
      await screen.findByText(
        'Order value $5.00 is below the $10 minimum. Increase the size. (paper)'
      )
    ).toBeTruthy();
  });
});

describe('TradePage live order ticket', () => {
  it('shows the price and size rounded to exchange rules before signing', async () => {
    renderTradePage();
    await connectSignerInTestnet();
    fireEvent.change(screen.getByLabelText('Limit Price (USD)'), {
      target: { value: '100000.123' },
    });
    fireEvent.change(screen.getByLabelText(/^Size/), { target: { value: '0.123456789' } });

    const size = formatHyperliquidSize(0.123456789, 5);
    const price = formatHyperliquidPrice(100000.123, 5);
    expect(size).toBe('0.12345');
    const notional = screen.getByText('Est. Notional').nextElementSibling;
    expect(notional?.textContent).toBe(formatFiat(Number(price) * Number(size), 'usd'));
    expect((await screen.findByTestId('rounded-order')).textContent).toContain(
      `Sends ${size} BTC at $${price}`
    );
  });

  it('shows the rounding error and disables signing for a size below one lot', async () => {
    renderTradePage();
    await connectSignerInTestnet();
    fireEvent.change(screen.getByLabelText(/^Size/), { target: { value: '0.000001' } });

    expect(await screen.findByText(/rounds to zero/)).toBeTruthy();
    expect(screen.queryByTestId('rounded-order')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Sign & Submit Long (Testnet)' }).hasAttribute('disabled')
    ).toBe(true);
  });
});

describe('TradePage builder fee approval', () => {
  it('does not ask an already approved signer again, and routes orders through the builder', async () => {
    builderFee.value = 50;
    renderTradePage();
    await connectSignerInTestnet();
    await waitFor(() =>
      expect(builderFee.lookup).toHaveBeenCalledWith(
        SIGNER,
        '0x1111111111111111111111111111111111111111',
        { isTestnet: true }
      )
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Approve Optional Builder Fee/ })).toBeNull()
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sign & Submit Long (Testnet)' }));
    await waitFor(() => expect(wallet.signAndSubmit).toHaveBeenCalledTimes(1));
    expect(wallet.signAndSubmit.mock.calls[0]?.[0]).toMatchObject({
      action: { builder: { b: '0x1111111111111111111111111111111111111111', f: 50 } },
    });
  });

  it('asks for approval when the recorded approval is below the fee', async () => {
    builderFee.value = 10;
    renderTradePage();
    await connectSignerInTestnet();
    await waitFor(() => expect(builderFee.lookup).toHaveBeenCalled());
    expect(
      await screen.findByRole('button', { name: /Approve Optional Builder Fee/ })
    ).toBeTruthy();
  });
});

describe('TradePage live signing', () => {
  it('signs an order with the network of the selected mode', async () => {
    renderTradePage();
    await connectSignerInTestnet();
    fireEvent.click(screen.getByRole('button', { name: 'Sign & Submit Long (Testnet)' }));
    await waitFor(() => expect(wallet.signAndSubmit).toHaveBeenCalledTimes(1));
    expect(wallet.signAndSubmit.mock.calls[0]?.[0]).toMatchObject({
      account: SIGNER,
      isTestnet: true,
      action: { type: 'order' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Mainnet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign & Submit Long (Mainnet)' }));
    await waitFor(() => expect(wallet.signAndSubmit).toHaveBeenCalledTimes(2));
    expect(wallet.signAndSubmit.mock.calls[1]?.[0]).toMatchObject({ isTestnet: false });
  });

  it('signs a cancel for the viewed order on the selected network', async () => {
    renderTradePage();
    await connectSignerInTestnet();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(wallet.signAndSubmit).toHaveBeenCalledTimes(1));
    expect(wallet.signAndSubmit.mock.calls[0]?.[0]).toMatchObject({
      isTestnet: true,
      action: { type: 'cancel', cancels: [{ a: 0, o: 7 }] },
    });
  });

  it('approves the builder fee on the selected network', async () => {
    renderTradePage();
    await connectSignerInTestnet();
    fireEvent.click(screen.getByRole('button', { name: /Approve Optional Builder Fee/ }));
    await waitFor(() => expect(wallet.approveBuilder).toHaveBeenCalledTimes(1));
    expect(wallet.approveBuilder.mock.calls[0]?.[0]).toMatchObject({
      account: SIGNER,
      maxFeeRate: '0.05%',
      isTestnet: true,
    });
  });

  it('explains a rejected builder approval in plain words', async () => {
    wallet.approveBuilder.mockRejectedValueOnce({ code: 4001, message: 'User denied' });
    renderTradePage();
    await connectSignerInTestnet();
    fireEvent.click(screen.getByRole('button', { name: /Approve Optional Builder Fee/ }));
    expect(await screen.findByText('You rejected the signature in your wallet.')).toBeTruthy();
  });

  it('never shows a live result under the paper banner after switching mid-signature', async () => {
    let resolveSignature: (value: { status: string; response: object }) => void = () => {};
    wallet.signAndSubmit.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSignature = resolve;
        })
    );
    renderTradePage();
    await connectSignerInTestnet();
    fireEvent.click(screen.getByRole('button', { name: 'Mainnet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Sign & Submit Long (Mainnet)' }));
    await waitFor(() => expect(wallet.signAndSubmit).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Paper Demo' }));
    await act(async () => {
      resolveSignature({ status: 'ok', response: {} });
    });

    expect(screen.getByText('Simulated: no real funds')).toBeTruthy();
    expect(screen.queryByText(/Order accepted on Hyperliquid/)).toBeNull();
  });
});

describe('TradePage live cancel', () => {
  it('shows Cancel only when the viewed account is the connected signer', async () => {
    renderTradePage();
    await connectSignerInTestnet();

    const addressInput = screen.getByLabelText('Hyperliquid EVM account address');
    fireEvent.change(addressInput, {
      target: { value: '0x2222222222222222222222222222222222222222' },
    });
    expect(await screen.findByRole('cell', { name: 'BTC-PERP' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    fireEvent.change(addressInput, { target: { value: SIGNER.toLowerCase() } });
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeTruthy();
  });
});

describe('TradePage paper storage', () => {
  it('says so when a stored account was invalid and reset', async () => {
    localStorage.setItem(PAPER_STORAGE_KEY, JSON.stringify({ version: 1, cashBalanceUsd: 'x' }));
    renderTradePage();
    expect(
      await screen.findByText('Saved paper account could not be read, so it was reset to $100,000.')
    ).toBeTruthy();
  });

  it('does not flag a stored account that is valid', async () => {
    localStorage.setItem(PAPER_STORAGE_KEY, JSON.stringify(createInitialPaperAccount()));
    renderTradePage();
    await screen.findByText('Paper Trading Portfolio');
    expect(screen.queryByText(/Saved paper account could not be read/)).toBeNull();
  });

  it('follows paper account changes made in another tab', async () => {
    renderTradePage();
    await screen.findByText('Paper Trading Portfolio');
    const other = {
      version: 1,
      startingEquityUsd: 100_000,
      cashBalanceUsd: 100_000,
      realizedPnlUsd: 0,
      nextOid: 2,
      positions: [],
      openOrders: [
        {
          oid: 1,
          coin: 'BTC',
          side: 'buy',
          limitPx: 95_000,
          size: 0.01,
          leverage: 5,
          reduceOnly: false,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      fills: [],
    };
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: PAPER_STORAGE_KEY, newValue: JSON.stringify(other) })
      );
    });
    expect(await screen.findByText('Open Paper Orders (1)')).toBeTruthy();
  });
});
