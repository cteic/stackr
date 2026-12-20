import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ADDRESS = '0xDE00000000000000000000000000000000000001';

function etherscanResponse(
  body: Record<string, string>,
  upstream: 'keyed' | 'public' = 'keyed'
): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'x-stackr-etherscan-upstream': upstream },
  });
}

function rpcResponse(result: string): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200 });
}

function requestedUrls(spy: { mock: { calls: unknown[][] } }): string[] {
  return spy.mock.calls.map((call) => String(call[0]));
}

/** Fresh module per test: the keyless answer is remembered for the session. */
async function loadEth() {
  vi.resetModules();
  return import('./eth.js');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('fetchEthBalance in the browser', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    vi.stubGlobal('location', { protocol: 'https:' });
  });

  it('returns the Etherscan balance when the keyed proxy succeeds', async () => {
    const { fetchEthBalance } = await loadEth();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        etherscanResponse({ status: '1', message: 'OK', result: '2500000000000000000' })
      );

    const balance = await fetchEthBalance(ADDRESS);

    expect(balance.chain).toBe('eth');
    expect(balance.balance).toBe('2.500000000000000000');
    expect(requestedUrls(fetchSpy)).toEqual([expect.stringContaining('/api/etherscan?')]);
  });

  it('keeps using Etherscan on later reads while the proxy holds a key', async () => {
    const { fetchEthBalance } = await loadEth();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(etherscanResponse({ status: '1', message: 'OK', result: '1' }))
      .mockResolvedValueOnce(etherscanResponse({ status: '1', message: 'OK', result: '2' }));

    await fetchEthBalance(ADDRESS);
    await fetchEthBalance(ADDRESS);

    expect(requestedUrls(fetchSpy).every((url) => url.startsWith('/api/etherscan?'))).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('falls back to JSON-RPC when keyless Etherscan rejects, then skips Etherscan', async () => {
    const { fetchEthBalance } = await loadEth();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        etherscanResponse(
          { status: '0', message: 'NOTOK', result: 'Missing/Invalid API Key' },
          'public'
        )
      )
      .mockResolvedValueOnce(rpcResponse('0x15af1d78b58c40000'))
      .mockResolvedValueOnce(rpcResponse('0x15af1d78b58c40000'));

    const first = await fetchEthBalance(ADDRESS);
    const second = await fetchEthBalance(ADDRESS);

    expect(first.balance).toBe('25.000000000000000000');
    expect(first.rawBalance).toBe('25000000000000000000');
    expect(second.rawBalance).toBe('25000000000000000000');
    const urls = requestedUrls(fetchSpy);
    expect(urls.filter((url) => url.startsWith('/api/etherscan'))).toHaveLength(1);
    expect(urls.slice(1)).toEqual(['/api/rpc/eth', '/api/rpc/eth']);
  });

  it('throws the Etherscan error when both Etherscan and JSON-RPC fail', async () => {
    const { fetchEthBalance } = await loadEth();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(etherscanResponse({ status: '0', message: 'NOTOK', result: '' }))
      .mockResolvedValueOnce(new Response('upstream error', { status: 502 }));

    await expect(fetchEthBalance(ADDRESS)).rejects.toThrow('Etherscan API error: NOTOK');
  });
});

describe('fetchEthBalance with no Etherscan key (no browser origin)', () => {
  it('sends no request to Etherscan and reads the balance over JSON-RPC', async () => {
    const { fetchEthBalance } = await loadEth();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(rpcResponse('0x15af1d78b58c40000'));

    const balance = await fetchEthBalance(ADDRESS);

    expect(balance.rawBalance).toBe('25000000000000000000');
    const urls = requestedUrls(fetchSpy);
    expect(urls.some((url) => url.includes('etherscan'))).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
