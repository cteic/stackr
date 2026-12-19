import { describe, expect, it, vi } from 'vitest';

import { createXverseUtxoAssetIndexer } from './btc-utxo-protection.js';

const TX = (n: number) => n.toString(16).padStart(64, '0');
const ADDR = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';

describe('Xverse indexer deadline', () => {
  it('fails closed when the whole paginated check runs past its deadline', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      vi.advanceTimersByTime(4_000);
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const offset = Number(url.searchParams.get('offset') ?? '0');
      const items = Array.from({ length: 25 }, (_, i) => ({
        txid: TX(offset + i + 1),
        vout: 0,
        inscriptions: [],
        runes: [],
      }));
      return Response.json({ items, total: 10_000, limit: 25, offset });
    });
    const indexer = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      pageSize: 25,
      totalDeadlineMs: 10_000,
      fetchImpl,
    });
    const result = await indexer.fetchAddressUtxoAssets(ADDR);
    vi.useRealTimers();
    expect(result).toMatchObject({ status: 'failed' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('stops at 20 pages rather than 50', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const offset = Number(url.searchParams.get('offset') ?? '0');
      const items = Array.from({ length: 25 }, (_, i) => ({
        txid: TX(offset + i + 1),
        vout: 0,
        inscriptions: [],
        runes: [],
      }));
      return Response.json({ items, total: 10_000, limit: 25, offset });
    });
    const indexer = createXverseUtxoAssetIndexer({ apiKey: 'k', pageSize: 25, fetchImpl });
    const result = await indexer.fetchAddressUtxoAssets(ADDR);
    expect(result).toMatchObject({ status: 'failed' });
    expect(fetchImpl).toHaveBeenCalledTimes(20);
  });
});
