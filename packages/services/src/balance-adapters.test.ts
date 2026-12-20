import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchBalance } from './index';

/** Build a minimal `Response`-like object backing a single fetch call. */
function mockFetchOnce(body: unknown, ok = true) {
  const fn = vi.fn(async (_url?: unknown, _init?: unknown) => ({
    ok,
    status: ok ? 200 : 500,
    statusText: ok ? 'OK' : 'Error',
    headers: new Headers(),
    json: async () => body,
  }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

/** ETH reads go to Etherscan only from a browser page, through the keyed proxy. */
function stubBrowserOrigin() {
  vi.stubGlobal('window', {});
  vi.stubGlobal('document', {});
  vi.stubGlobal('location', { protocol: 'https:' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('balance adapters — normalization', () => {
  it('normalizes a Blockstream BTC payload (confirmed + mempool, 8 decimals)', async () => {
    mockFetchOnce({
      chain_stats: { funded_txo_sum: 150_000_000, spent_txo_sum: 50_000_000 },
      mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
    });

    const balance = await fetchBalance('btc', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4');

    expect(balance).toMatchObject({
      chain: 'btc',
      address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      rawBalance: '100000000',
      balance: '1.00000000',
    });
    // updatedAt must be a valid ISO timestamp (egress schema enforces this).
    expect(() => new Date(balance.updatedAt).toISOString()).not.toThrow();
  });

  it('normalizes an Etherscan ETH payload (18 decimals)', async () => {
    stubBrowserOrigin();
    mockFetchOnce({ status: '1', message: 'OK', result: '1000000000000000000' });

    const balance = await fetchBalance('eth', '0x00000000219ab540356cBB839Cbe05303d7705Fa');

    expect(balance).toMatchObject({
      chain: 'eth',
      rawBalance: '1000000000000000000',
      balance: '1.000000000000000000',
    });
  });

  it('normalizes a Solana getBalance payload (9 decimals)', async () => {
    mockFetchOnce({ result: { context: { slot: 1 }, value: 2_000_000_000 } });

    const balance = await fetchBalance('sol', '7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF');

    expect(balance).toMatchObject({
      chain: 'sol',
      rawBalance: '2000000000',
      balance: '2.000000000',
    });
  });

  it('normalizes a Sui getBalance payload (9 decimals, MIST string)', async () => {
    mockFetchOnce({ data: { address: { balance: { totalBalance: '4000000000' } } } });

    const balance = await fetchBalance('sui', `0x${'b'.repeat(64)}`);

    expect(balance).toMatchObject({
      chain: 'sui',
      rawBalance: '4000000000',
      balance: '4.000000000',
    });
  });

  it('normalizes a Hiro STX payload (6 decimals)', async () => {
    mockFetchOnce({ balance: '5000000' });

    const balance = await fetchBalance('stx', 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');

    expect(balance).toMatchObject({ chain: 'stx', rawBalance: '5000000', balance: '5.000000' });
  });
});

describe('balance adapters — boundary enforcement', () => {
  it('throws a context-tagged error when the vendor shape is wrong (ingress)', async () => {
    mockFetchOnce({ unexpected: true });

    await expect(fetchBalance('btc', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4')).rejects.toThrow(
      /btc\.fetchBalance\(ingress\)/
    );
  });

  it('surfaces Etherscan in-band errors (status !== "1")', async () => {
    stubBrowserOrigin();
    mockFetchOnce({ status: '0', message: 'NOTOK', result: 'rate limited' });

    await expect(fetchBalance('eth', '0x00000000219ab540356cBB839Cbe05303d7705Fa')).rejects.toThrow(
      /Etherscan API error: NOTOK/
    );
  });

  it('never carries an api key in the ETH request — the proxy applies it server-side', async () => {
    stubBrowserOrigin();
    const fn = mockFetchOnce({ status: '1', message: 'OK', result: '0' });

    await fetchBalance('eth', '0x00000000219ab540356cBB839Cbe05303d7705Fa');

    // Browser context → the proxy path, and crucially no `apikey` is ever
    // interpolated client-side.
    const calledUrl = String(fn.mock.calls[0]?.[0]);
    expect(calledUrl).not.toContain('apikey=');
  });
});
