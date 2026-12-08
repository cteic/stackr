import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchStxBalance, lookupStacksBnsName } from './stx';

const ADDRESS = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubResponse(response: Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(response))
  );
}

describe('fetchStxBalance', () => {
  it('converts the micro-STX balance to STX', async () => {
    stubResponse(Response.json({ balance: '1500000' }));

    await expect(fetchStxBalance(ADDRESS)).resolves.toMatchObject({
      chain: 'stx',
      address: ADDRESS,
      rawBalance: '1500000',
      balance: '1.500000',
    });
  });

  it('rejects when Hiro answers with an error status', async () => {
    stubResponse(new Response('', { status: 503, statusText: 'Service Unavailable' }));

    await expect(fetchStxBalance(ADDRESS)).rejects.toThrow(
      'Failed to fetch STX balance: 503 Service Unavailable'
    );
  });
});

describe('lookupStacksBnsName', () => {
  it('returns the first name the address owns', async () => {
    stubResponse(Response.json({ names: ['pete.btc', 'other.btc'] }));

    await expect(lookupStacksBnsName(ADDRESS)).resolves.toBe('pete.btc');
  });

  it('returns null when the address owns no names', async () => {
    stubResponse(Response.json({}));

    await expect(lookupStacksBnsName(ADDRESS)).resolves.toBeNull();
  });

  it('returns null when Hiro answers with an error status', async () => {
    stubResponse(new Response('', { status: 404 }));

    await expect(lookupStacksBnsName(ADDRESS)).resolves.toBeNull();
  });

  it('returns null for a malformed payload', async () => {
    stubResponse(Response.json({ names: 'pete.btc' }));

    await expect(lookupStacksBnsName(ADDRESS)).resolves.toBeNull();
  });
});
