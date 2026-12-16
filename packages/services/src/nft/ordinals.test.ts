import { describe, expect, it, vi } from 'vitest';

import { fetchOrdinals } from './ordinals.js';

const ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const ID = `${'a'.repeat(64)}i0`;

const inscription = {
  id: ID,
  number: 1234,
  contentType: 'video/mp4',
  contentUrl: `https://content.example/${ID}`,
  collectionFloorPrice: {},
};

function respondWith(body: unknown, status = 200) {
  return vi.fn(async () => Response.json(body, { status }));
}

describe('fetchOrdinals', () => {
  it('reads through the same-origin route and maps an inscription', async () => {
    const fetchImpl = respondWith({
      items: [
        {
          ...inscription,
          name: 'Clip #7',
          collectionId: 'clips',
          collectionName: 'Clips',
          collectionFloorPrice: { valueInSats: '1250000' },
        },
      ],
    });

    await expect(fetchOrdinals(ADDRESS, fetchImpl)).resolves.toEqual([
      {
        chain: 'btc',
        protocol: 'ordinal',
        contractId: 'clips',
        tokenId: ID,
        name: 'Clip #7',
        media: { url: inscription.contentUrl, contentType: 'video/mp4' },
        collection: { name: 'Clips', floorPrice: { amount: '0.0125', symbol: 'BTC' } },
        owner: ADDRESS,
      },
    ]);
    expect(fetchImpl).toHaveBeenCalledWith(`/api/ordinals/${ADDRESS}`);
  });

  it('names an inscription by number when it has no name or collection', async () => {
    const [asset] = await fetchOrdinals(ADDRESS, respondWith({ items: [inscription] }));
    expect(asset).toMatchObject({ name: 'Inscription 1234', contractId: 'ordinals' });
    expect(asset?.collection).toBeUndefined();
  });

  it('uses the type of the content a delegate points to', async () => {
    const [asset] = await fetchOrdinals(
      ADDRESS,
      respondWith({
        items: [
          { ...inscription, contentType: 'text/plain', effectiveContentType: 'image/PNG; x=1' },
        ],
      })
    );
    expect(asset?.media.contentType).toBe('image/png');
  });

  it('gives a link that is not https no preview', async () => {
    const [asset] = await fetchOrdinals(
      ADDRESS,
      respondWith({ items: [{ ...inscription, contentUrl: 'javascript:alert(1)' }] })
    );
    expect(asset?.media.contentType).toBeUndefined();
  });

  it('rejects a failed read and a malformed one, so neither looks like an empty wallet', async () => {
    await expect(fetchOrdinals(ADDRESS, respondWith({}, 503))).rejects.toThrow(/503/);
    await expect(fetchOrdinals(ADDRESS, respondWith({}))).rejects.toThrow();
  });

  it('refuses an invalid address before any request', async () => {
    const fetchImpl = respondWith({ items: [] });
    await expect(fetchOrdinals('nope', fetchImpl)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
