import { createInitialPaperAccount } from '@stackr/features';
import { describe, expect, it } from 'vitest';

import { readStoredPaperAccount } from './paper-account-storage';

describe('readStoredPaperAccount', () => {
  it('does not flag an empty slot or a stored fresh account as reset', () => {
    expect(readStoredPaperAccount(null).wasReset).toBe(false);
    expect(readStoredPaperAccount('').wasReset).toBe(false);
    expect(readStoredPaperAccount(JSON.stringify(createInitialPaperAccount())).wasReset).toBe(
      false
    );
  });

  it('keeps a valid stored account', () => {
    const stored = { ...createInitialPaperAccount(), cashBalanceUsd: 90_000, nextOid: 4 };
    const result = readStoredPaperAccount(JSON.stringify(stored));
    expect(result.wasReset).toBe(false);
    expect(result.state.cashBalanceUsd).toBe(90_000);
  });

  it('flags a stored account with one bad field as reset', () => {
    const stored = { ...createInitialPaperAccount(), cashBalanceUsd: 'lots' };
    const result = readStoredPaperAccount(JSON.stringify(stored));
    expect(result.wasReset).toBe(true);
    expect(result.state).toEqual(createInitialPaperAccount());
    expect(readStoredPaperAccount('{not json').wasReset).toBe(true);
  });
});
