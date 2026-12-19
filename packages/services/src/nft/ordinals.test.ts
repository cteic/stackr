import { describe, expect, it, vi } from 'vitest';

import {
  fetchOrdinals,
  isNftSourceUnavailableError,
  isOrdinalInscriptionId,
  isTextPreviewContentType,
  ORDINALS_MAX_PAGES,
  ORDINALS_PAGE_LIMIT,
} from './ordinals.js';

const ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const ID = `${'a'.repeat(64)}i0`;

interface InscriptionFixture {
  id: string;
  number?: number;
  name?: string;
  contentType?: string;
  effectiveContentType?: string;
  contentUrl?: string;
  collectionId?: string;
  collectionName?: string;
  collectionFloorPrice?: { valueInSats?: string };
}

const inscription: InscriptionFixture = {
  id: ID,
  number: 1234,
  contentType: 'video/mp4',
  contentUrl: `https://content.example/${ID}`,
  collectionFloorPrice: {},
};

function makeInscription(
  index: number,
  overrides: Partial<InscriptionFixture> = {}
): InscriptionFixture {
  const id = `${index.toString(16).padStart(64, '0')}i0`;
  return {
    id,
    number: 1000 + index,
    contentType: 'image/png',
    contentUrl: `https://content.example/${id}`,
    ...overrides,
  };
}

function respondWith(body: unknown, status = 200) {
  return vi.fn(async () => Response.json(body, { status }));
}

interface PaginatedFixtureOptions {
  includeTotal?: boolean;
  overlapWithPrevious?: number;
  failAtOffset?: number;
}

function urlFromInput(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Offset-dependent pagination fixture that reads offset and limit from the request URL. */
function paginatedFixture(
  allItems: readonly InscriptionFixture[],
  options: PaginatedFixtureOptions = {}
) {
  const requestedOffsets: number[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request) => {
    const parsed = new URL(urlFromInput(input), 'https://stackr.ie');
    const offset = Number(parsed.searchParams.get('offset') ?? '0');
    const limit = Number(parsed.searchParams.get('limit') ?? String(ORDINALS_PAGE_LIMIT));
    requestedOffsets.push(offset);

    if (options.failAtOffset !== undefined && offset === options.failAtOffset) {
      return Response.json({ error: 'upstream error' }, { status: 502 });
    }

    const overlap = offset > 0 ? (options.overlapWithPrevious ?? 0) : 0;
    const start = Math.max(0, offset - overlap);
    const slice = allItems.slice(start, start + limit);
    const payload = options.includeTotal
      ? { items: slice, total: allItems.length, offset, limit }
      : { items: slice, offset, limit };
    return Response.json(payload);
  });

  return { fetchImpl, requestedOffsets };
}

describe('isOrdinalInscriptionId', () => {
  it('accepts canonical 64-hex-char inscription IDs and rejects invalid values', () => {
    expect(isOrdinalInscriptionId(ID)).toBe(true);
    expect(isOrdinalInscriptionId(`${'A'.repeat(64)}i42`)).toBe(true);
    expect(isOrdinalInscriptionId('not-an-id')).toBe(false);
    expect(isOrdinalInscriptionId(`../${ID}`)).toBe(false);
  });
});

describe('isTextPreviewContentType', () => {
  it('identifies text and JSON types while excluding HTML and binary media', () => {
    expect(isTextPreviewContentType('text/plain')).toBe(true);
    expect(isTextPreviewContentType('text/plain; charset=utf-8')).toBe(true);
    expect(isTextPreviewContentType('text/markdown')).toBe(true);
    expect(isTextPreviewContentType('application/json')).toBe(true);
    expect(isTextPreviewContentType('application/ld+json')).toBe(true);
    expect(isTextPreviewContentType('text/html')).toBe(false);
    expect(isTextPreviewContentType('application/xhtml+xml')).toBe(false);
    expect(isTextPreviewContentType('image/png')).toBe(false);
    expect(isTextPreviewContentType(undefined)).toBe(false);
  });
});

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
    expect(fetchImpl).toHaveBeenCalledWith(
      `/api/ordinals/${ADDRESS}?offset=0&limit=${ORDINALS_PAGE_LIMIT}`
    );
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
    expect(asset?.media.previewUrl).toBeUndefined();
  });

  it('attaches a same-origin previewUrl for HTTPS text and JSON inscriptions', async () => {
    const [textAsset, jsonAsset, htmlAsset] = await fetchOrdinals(
      ADDRESS,
      respondWith({
        items: [
          makeInscription(1, { contentType: 'text/plain; charset=utf-8' }),
          makeInscription(2, { contentType: 'application/json' }),
          makeInscription(3, { contentType: 'text/html' }),
        ],
      })
    );

    expect(textAsset?.media.contentType).toBe('text/plain');
    expect(textAsset?.media.previewUrl).toBe(`/api/ordinals/content/${textAsset?.tokenId}`);
    expect(jsonAsset?.media.contentType).toBe('application/json');
    expect(jsonAsset?.media.previewUrl).toBe(`/api/ordinals/content/${jsonAsset?.tokenId}`);
    expect(htmlAsset?.media.contentType).toBe('text/html');
    expect(htmlAsset?.media.previewUrl).toBeUndefined();
  });

  it('gives a link that is not https no preview and never passes it on', async () => {
    const [asset] = await fetchOrdinals(
      ADDRESS,
      respondWith({
        items: [{ ...inscription, contentType: 'image/png', contentUrl: 'javascript:alert(1)' }],
      })
    );
    expect(asset?.media.contentType).toBeUndefined();
    expect(asset?.media.previewUrl).toBeUndefined();
    expect(asset?.media.url).not.toContain('javascript:');
  });

  it('still previews text through the same-origin route when no content link is given', async () => {
    const [textAsset, imageAsset] = await fetchOrdinals(
      ADDRESS,
      respondWith({
        items: [
          makeInscription(1, { contentType: 'text/plain', contentUrl: undefined }),
          makeInscription(2, { contentType: 'image/png', contentUrl: undefined }),
        ],
      })
    );
    expect(textAsset?.media.contentType).toBe('text/plain');
    expect(textAsset?.media.previewUrl).toBe(`/api/ordinals/content/${textAsset?.tokenId}`);
    expect(imageAsset?.media.contentType).toBeUndefined();
    expect(imageAsset?.media.url.startsWith('/api/ordinals/')).toBe(true);
  });

  it('names an inscription by its id when the number is unknown', async () => {
    const [asset] = await fetchOrdinals(
      ADDRESS,
      respondWith({ items: [{ ...inscription, number: undefined }] })
    );
    expect(asset?.name).toBe(`Inscription ${ID.slice(0, 8)}…${ID.slice(-4)}`);
  });

  it('paginates across multiple pages until offset reaches total', async () => {
    const allItems = Array.from({ length: 130 }, (_, index) => makeInscription(index));
    const { fetchImpl, requestedOffsets } = paginatedFixture(allItems, { includeTotal: true });

    const assets = await fetchOrdinals(ADDRESS, fetchImpl);

    expect(requestedOffsets).toEqual([0, 60, 120]);
    expect(assets).toHaveLength(130);
    expect(assets[0]?.tokenId).toBe(allItems[0]?.id);
    expect(assets[129]?.tokenId).toBe(allItems[129]?.id);
  });

  it('paginates without total and stops on the first short page', async () => {
    const allItems = Array.from({ length: 85 }, (_, index) => makeInscription(index));
    const { fetchImpl, requestedOffsets } = paginatedFixture(allItems, { includeTotal: false });

    const assets = await fetchOrdinals(ADDRESS, fetchImpl);

    expect(requestedOffsets).toEqual([0, 60]);
    expect(assets).toHaveLength(85);
  });

  it('stops at the page cap even when more inscriptions exist', async () => {
    const allItems = Array.from(
      { length: ORDINALS_PAGE_LIMIT * (ORDINALS_MAX_PAGES + 2) },
      (_, index) => makeInscription(index)
    );
    const { fetchImpl, requestedOffsets } = paginatedFixture(allItems, { includeTotal: true });

    const assets = await fetchOrdinals(ADDRESS, fetchImpl);

    expect(requestedOffsets).toHaveLength(ORDINALS_MAX_PAGES);
    expect(requestedOffsets[0]).toBe(0);
    expect(requestedOffsets[ORDINALS_MAX_PAGES - 1]).toBe(
      ORDINALS_PAGE_LIMIT * (ORDINALS_MAX_PAGES - 1)
    );
    expect(assets).toHaveLength(ORDINALS_PAGE_LIMIT * ORDINALS_MAX_PAGES);
  });

  it('deduplicates inscriptions repeated across overlapping pages', async () => {
    const allItems = Array.from({ length: 75 }, (_, index) => makeInscription(index));
    const { fetchImpl, requestedOffsets } = paginatedFixture(allItems, {
      includeTotal: false,
      overlapWithPrevious: 5,
    });

    const assets = await fetchOrdinals(ADDRESS, fetchImpl);

    expect(requestedOffsets).toEqual([0, 60]);
    expect(assets).toHaveLength(75);
    expect(new Set(assets.map((asset) => asset.tokenId)).size).toBe(75);
  });

  it('stops cleanly if upstream ignores offset and repeats identical items', async () => {
    const repeatedPage = Array.from({ length: ORDINALS_PAGE_LIMIT }, (_, index) =>
      makeInscription(index)
    );
    const fetchImpl = respondWith({ items: repeatedPage, total: 500 });

    const assets = await fetchOrdinals(ADDRESS, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(assets).toHaveLength(ORDINALS_PAGE_LIMIT);
  });

  it('distinguishes an unavailable indexer from a successful empty lookup', async () => {
    const unavailable = respondWith({ items: [], configured: false });
    const empty = respondWith({ items: [], configured: true });

    const error = await fetchOrdinals(ADDRESS, unavailable).catch((caught: unknown) => caught);
    expect(isNftSourceUnavailableError(error)).toBe(true);
    expect(error).toMatchObject({ protocol: 'ordinal' });
    const failed = await fetchOrdinals(ADDRESS, respondWith({}, 503)).catch(
      (caught: unknown) => caught
    );
    expect(isNftSourceUnavailableError(failed)).toBe(false);
    await expect(fetchOrdinals(ADDRESS, empty)).resolves.toEqual([]);
    expect(unavailable).toHaveBeenCalledTimes(1);
    expect(empty).toHaveBeenCalledTimes(1);
  });

  it('rejects a failed read on page 1 or a later page, and rejects malformed payloads', async () => {
    await expect(fetchOrdinals(ADDRESS, respondWith({}, 503))).rejects.toThrow(/503/);
    await expect(fetchOrdinals(ADDRESS, respondWith({}))).rejects.toThrow();

    const allItems = Array.from({ length: 120 }, (_, index) => makeInscription(index));
    const { fetchImpl } = paginatedFixture(allItems, { includeTotal: true, failAtOffset: 60 });
    await expect(fetchOrdinals(ADDRESS, fetchImpl)).rejects.toThrow(/502/);
  });

  it('refuses an invalid address before any request', async () => {
    const fetchImpl = respondWith({ items: [] });
    await expect(fetchOrdinals('nope', fetchImpl)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
