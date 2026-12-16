import { describe, expect, it, vi } from 'vitest';

import {
  parsePositiveDecimalInput,
  resolveLimitPriceInput,
  subscribeEvmAccountChanges,
  type Eip1193Provider,
} from './hyperliquid-wallet';

describe('resolveLimitPriceInput and parsePositiveDecimalInput', () => {
  it('uses markPx only when the limit price input is blank', () => {
    expect(resolveLimitPriceInput('', 95_000)).toEqual({
      valid: true,
      price: 95_000,
      error: null,
    });
    expect(resolveLimitPriceInput('   ', 95_000)).toEqual({
      valid: true,
      price: 95_000,
      error: null,
    });
  });

  it('rejects invalid non-empty limit prices instead of silently falling back to markPx', () => {
    for (const bad of ['0', '-50', 'abc', '95000abc', '1.2.3', 'NaN']) {
      const result = resolveLimitPriceInput(bad, 95_000);
      expect(result.valid).toBe(false);
      expect(result.price).toBeNull();
      expect(result.error).toMatch(/positive limit price/i);
    }
  });

  it('parses strictly valid positive decimals and rejects trailing junk', () => {
    expect(parsePositiveDecimalInput('0.01')).toBe(0.01);
    expect(parsePositiveDecimalInput('.5')).toBe(0.5);
    expect(parsePositiveDecimalInput('95000.25')).toBe(95000.25);
    expect(parsePositiveDecimalInput('0.01abc')).toBeNull();
    expect(parsePositiveDecimalInput('0')).toBeNull();
    expect(parsePositiveDecimalInput('-1')).toBeNull();
  });
});

describe('subscribeEvmAccountChanges', () => {
  it('syncs account changes, handles disconnects, and removes its listener on cleanup', () => {
    const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const provider: Eip1193Provider = {
      request: vi.fn(),
      on(event, listener) {
        let set = handlers.get(event);
        if (set === undefined) {
          set = new Set();
          handlers.set(event, set);
        }
        set.add(listener);
      },
      removeListener(event, listener) {
        handlers.get(event)?.delete(listener);
      },
    };

    const seen: Array<string | null> = [];
    const unsubscribe = subscribeEvmAccountChanges(provider, (acct) => seen.push(acct));
    const addr1 = '0x1111111111111111111111111111111111111111';
    const addr2 = '0x2222222222222222222222222222222222222222';

    for (const fn of handlers.get('accountsChanged') ?? []) fn([addr1]);
    for (const fn of handlers.get('accountsChanged') ?? []) fn([addr2]);
    for (const fn of handlers.get('accountsChanged') ?? []) fn([]);

    expect(seen).toEqual([addr1, addr2, null]);

    unsubscribe();
    for (const fn of handlers.get('accountsChanged') ?? []) fn([addr1]);
    expect(seen).toEqual([addr1, addr2, null]);
  });
});
