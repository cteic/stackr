import { describe, expect, it } from 'vitest';

import { knownChange24h } from './price-change';

describe('knownChange24h', () => {
  it('treats a marked stand-in zero as unknown', () => {
    expect(knownChange24h({ change24h: 0, change24hMissing: true })).toBeNull();
  });

  it('keeps a real zero and a real move', () => {
    expect(knownChange24h({ change24h: 0 })).toBe(0);
    expect(knownChange24h({ change24h: -2.5 })).toBe(-2.5);
  });
});
