import type { Transaction } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import type { AccountBalance } from './queries';
import type { SignRequest } from './sign-requests';
import {
  derivePortfolioTotal,
  hasOwnedFunds,
  toActivityItems,
  toSignRequestSheetData,
} from './wallet-ui-adapters';

describe('toActivityItems', () => {
  it('maps transactions into wallet-ui ActivityItem rows preserving unknown direction and null amount', () => {
    const txs: Transaction[] = [
      {
        chain: 'btc',
        hash: 'abc123',
        type: 'receive',
        amount: '0.25',
        counterparty: 'bc1qsender0000000000000000000000000',
        timestamp: '2026-07-03T11:00:00Z',
        confirmed: true,
      },
      {
        chain: 'eth',
        hash: 'def456',
        type: 'unknown',
        amount: null,
        counterparty: '0x000000000000000000000000000000000000dead',
        timestamp: '2026-07-03T11:30:00Z',
        confirmed: false,
      },
    ];

    expect(toActivityItems(txs)).toEqual([
      {
        id: 'btc-abc123',
        chain: 'btc',
        direction: 'receive',
        amount: '0.25',
        symbol: 'BTC',
        timestamp: '2026-07-03T11:00:00Z',
        status: 'confirmed',
        counterparty: 'bc1qsender0000000000000000000000000',
      },
      {
        id: 'eth-def456',
        chain: 'eth',
        direction: 'unknown',
        amount: null,
        symbol: 'ETH',
        timestamp: '2026-07-03T11:30:00Z',
        status: 'pending',
        counterparty: '0x000000000000000000000000000000000000dead',
      },
    ]);
  });
});

describe('toSignRequestSheetData', () => {
  it('maps SignRequest security fields without dropping originVerified or warning', () => {
    const request: SignRequest = {
      id: 'req-1',
      chain: 'stx',
      origin: 'Paired device · 9a2f0b1c',
      originVerified: false,
      kind: 'message',
      display: 'Sign in to Stackr',
      warning: 'Raw hex payload',
      payload: '0xdeadbeef',
      receivedAt: '2026-07-03T12:00:00Z',
    };

    const data = toSignRequestSheetData(request);
    expect(data.origin).toBe('Paired device · 9a2f0b1c');
    expect(data.originVerified).toBe(false);
    expect(data.title).toBe('Sign message');
    expect(data.warning).toBe('Raw hex payload');
    expect(data.fields).toEqual([
      { label: 'Kind', value: 'message' },
      { label: 'Payload', value: 'Sign in to Stackr' },
    ]);
  });
});

describe('derivePortfolioTotal', () => {
  it('returns Loading… during initial fetch instead of a fake $0.00', () => {
    const result = derivePortfolioTotal({
      accountCount: 2,
      balances: undefined,
      prices: undefined,
      currency: 'usd',
      balancesPending: true,
      pricesPending: true,
      hasError: false,
    });
    expect(result.displayText).toBe('Loading…');
    expect(result.isIncomplete).toBe(false);
  });

  it('returns em-dash and marks incomplete when all reads fail', () => {
    const result = derivePortfolioTotal({
      accountCount: 2,
      balances: [],
      prices: [],
      currency: 'usd',
      balancesPending: false,
      pricesPending: false,
      hasError: true,
    });
    expect(result.displayText).toBe('-');
    expect(result.isIncomplete).toBe(true);
  });

  it('sums priced balances and flags partial coverage', () => {
    const result = derivePortfolioTotal({
      accountCount: 2,
      balances: [
        {
          account: {
            source: 'privy',
            wallet: {
              id: '1',
              chain: 'eth',
              address: '0x1111111111111111111111111111111111111111',
              label: 'Ethereum',
              createdAt: '2026-07-03T00:00:00Z',
            },
          },
          balance: {
            chain: 'eth',
            address: '0x1111111111111111111111111111111111111111',
            rawBalance: '1500000000000000000',
            balance: '1.5',
            updatedAt: '2026-07-03T00:00:00Z',
          },
        },
      ],
      prices: [
        {
          chain: 'eth',
          currency: 'usd',
          usdPrice: 3000,
          fiatPrice: 3000,
          change24h: 2.5,
          updatedAt: '2026-07-03T00:00:00Z',
        },
      ],
      currency: 'usd',
      balancesPending: false,
      pricesPending: false,
      hasError: false,
    });

    expect(result.totalFiat).toBe(4500);
    expect(result.displayText).toBe('$4,500.00');
    expect(result.isIncomplete).toBe(true);
  });
});

describe('hasOwnedFunds', () => {
  function ownedBalance(balance: string): AccountBalance {
    return {
      account: {
        source: 'local',
        wallet: {
          id: 'owned-btc',
          chain: 'btc',
          address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
          label: 'Bitcoin',
          createdAt: '2026-07-03T00:00:00Z',
        },
      },
      balance: {
        chain: 'btc',
        address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        rawBalance: '0',
        balance,
        updatedAt: '2026-07-03T00:00:00Z',
      },
    };
  }

  it('turns the banner urgent from owned token amounts alone, with no price loaded', () => {
    expect(hasOwnedFunds([ownedBalance('0.0001')])).toBe(true);
  });

  it('reports no funds for zero balances or no data yet', () => {
    expect(hasOwnedFunds([ownedBalance('0')])).toBe(false);
    expect(hasOwnedFunds(undefined)).toBe(false);
  });
});
