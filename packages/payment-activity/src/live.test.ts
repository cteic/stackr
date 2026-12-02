import { describe, expect, it } from 'vitest';
import { parseLngetSnapshot } from './live.js';

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    network: 'regtest',
    observedAt: '2026-12-02T21:00:00.000Z',
    omitted: 0,
    truncated: false,
    records: [],
    ...overrides,
  };
}

describe('local lnget snapshot', () => {
  it('accepts a versioned test-network snapshot', () => {
    expect(parseLngetSnapshot(JSON.stringify(snapshot()))).toEqual(snapshot());
  });
  it.each([
    { network: 'mainnet' },
    { version: 2 },
    { token: 'secret' },
    { observedAt: '2026-02-30T00:00:00.000Z' },
    { omitted: -1 },
    { omitted: 1001 },
    { truncated: 'yes' },
    { records: [{ preimage: 'secret' }] },
  ])('rejects invalid snapshots', overrides => {
    expect(() => parseLngetSnapshot(JSON.stringify(snapshot(overrides)))).toThrow();
  });
});
