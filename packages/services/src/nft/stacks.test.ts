import { describe, expect, it } from 'vitest';

import {
  buildStacksNftAsset,
  fetchStacksNfts,
  mergeTokenMetadata,
  normalizeStxFloor,
  parseAssetIdentifier,
  parseGammaMetadata,
  parseHiroMetadata,
  tokenIdFromRepr,
} from './stacks.js';

// Sanitized Hiro holdings response (`/extended/v1/tokens/nft/holdings`). The
// `asset_identifier` is `<contract-id>::<asset-name>` and `value.repr` is the
// Clarity token id.
const holdingsFixture = {
  limit: 200,
  offset: 0,
  total: 1,
  results: [
    {
      asset_identifier:
        'SP2X0TZ59D5SZ8ACQ6YMCHHNR2ZN51Z32E2CJ173.the-explorer-guild::The-Explorer-Guild',
      value: { hex: '0x0100000000000000000000000000000d55', repr: 'u3413' },
    },
  ],
};

// Sanitized Hiro token metadata (`/metadata/v1/nft/<contract>/<id>`).
const hiroMetadataFixture = {
  token_uri: 'ipfs://QmTokenUri/3413.json',
  metadata: {
    name: 'Explorer #3413 (Hiro)',
    description: 'Description from Hiro',
    image: 'ipfs://QmHiroImage/3413.png',
    attributes: [
      { trait_type: 'Background', value: 'Blue' },
      { trait_type: 'Level', value: 7 },
    ],
  },
};

// Representative Gamma collectible (`/get-stacks-nft?id=<contract>_<id>`).
const gammaMetadataFixture = {
  name: 'The Explorer Guild #3413',
  description: 'Description from Gamma',
  content_url: 'ipfs://QmGammaImage/3413.png',
  content_type: 'image/png',
  collection: { name: 'The Explorer Guild', floor_price: 125500000, total_count: 10000 },
  rarity_rank: 42,
};

interface Routes {
  holdings: unknown;
  gamma?: unknown | 'reject';
  hiro?: unknown | 'reject';
}

function jsonResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => data,
  } as unknown as Response;
}

function errorResponse(): Response {
  return {
    ok: false,
    status: 500,
    statusText: 'Server Error',
    json: async () => ({}),
  } as unknown as Response;
}

function makeFetch(routes: Routes): typeof fetch {
  return (async (input: string) => {
    const url = String(input);
    if (url.includes('/nft/holdings')) return jsonResponse(routes.holdings);
    if (url.includes('gamma.io')) {
      return routes.gamma === 'reject' ? errorResponse() : jsonResponse(routes.gamma);
    }
    if (url.includes('/metadata/v1/nft/')) {
      return routes.hiro === 'reject' ? errorResponse() : jsonResponse(routes.hiro);
    }
    return errorResponse();
  }) as unknown as typeof fetch;
}

const OWNER = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86BZWVF6JM75H';
const detectType = async (): Promise<string | undefined> => 'image/png';

describe('parseAssetIdentifier', () => {
  it('splits a contract id from its asset name', () => {
    expect(parseAssetIdentifier('SP2X0.contract::AssetName')).toEqual({
      contractId: 'SP2X0.contract',
      assetName: 'AssetName',
    });
  });
});

describe('tokenIdFromRepr', () => {
  it('strips the Clarity uint prefix', () => {
    expect(tokenIdFromRepr('u3413')).toBe('3413');
  });
});

describe('normalizeStxFloor', () => {
  it('treats an integer as micro-STX and converts to STX (decimal-safe)', () => {
    expect(normalizeStxFloor(125500000)).toEqual({ amount: '125.5', symbol: 'STX' });
  });

  it('passes a decimal value through as STX', () => {
    expect(normalizeStxFloor('125.5')).toEqual({ amount: '125.5', symbol: 'STX' });
  });

  it('returns undefined for a zero or empty floor', () => {
    expect(normalizeStxFloor(0)).toBeUndefined();
    expect(normalizeStxFloor('')).toBeUndefined();
  });
});

describe('mergeTokenMetadata', () => {
  it('prefers Gamma and fills gaps from Hiro', () => {
    const merged = mergeTokenMetadata(
      { name: 'Gamma name', contentType: 'image/png' },
      { name: 'Hiro name', description: 'Hiro desc', mediaUrl: 'ipfs://hiro' }
    );
    expect(merged.name).toBe('Gamma name');
    expect(merged.description).toBe('Hiro desc');
    expect(merged.contentType).toBe('image/png');
    expect(merged.mediaUrl).toBe('ipfs://hiro');
  });
});

describe('fetchStacksNfts', () => {
  it('merges Gamma (preferred) over Hiro into a normalized asset', async () => {
    const assets = await fetchStacksNfts(OWNER, {
      fetchImpl: makeFetch({
        holdings: holdingsFixture,
        gamma: gammaMetadataFixture,
        hiro: hiroMetadataFixture,
      }),
      detectType,
    });

    expect(assets).toHaveLength(1);
    const asset = assets[0];
    expect(asset.chain).toBe('stx');
    expect(asset.protocol).toBe('sip9');
    expect(asset.contractId).toBe('SP2X0TZ59D5SZ8ACQ6YMCHHNR2ZN51Z32E2CJ173.the-explorer-guild');
    expect(asset.tokenId).toBe('3413');
    // Gamma wins name, description, media and content type.
    expect(asset.name).toBe('The Explorer Guild #3413');
    expect(asset.description).toBe('Description from Gamma');
    expect(asset.media.url).toBe('https://ipfs.io/ipfs/QmGammaImage/3413.png');
    expect(asset.media.contentType).toBe('image/png');
    // Floor converted from micro-STX, decimal-safe.
    expect(asset.collection?.floorPrice).toEqual({ amount: '125.5', symbol: 'STX' });
    expect(asset.collection?.name).toBe('The Explorer Guild');
    expect(asset.rarityRank).toBe(42);
    // Attributes only Hiro carried still survive the merge.
    expect(asset.attributes).toEqual([
      { trait: 'Background', value: 'Blue' },
      { trait: 'Level', value: '7' },
    ]);
    expect(asset.owner).toBe(OWNER);
  });

  it('falls back to Hiro when Gamma is unavailable', async () => {
    const assets = await fetchStacksNfts(OWNER, {
      fetchImpl: makeFetch({
        holdings: holdingsFixture,
        gamma: 'reject',
        hiro: hiroMetadataFixture,
      }),
      detectType,
    });

    expect(assets).toHaveLength(1);
    const asset = assets[0];
    expect(asset.name).toBe('Explorer #3413 (Hiro)');
    expect(asset.description).toBe('Description from Hiro');
    expect(asset.media.url).toBe('https://ipfs.io/ipfs/QmHiroImage/3413.png');
    // Hiro carries no content type, so it is detected from the resolved URL.
    expect(asset.media.contentType).toBe('image/png');
    // Hiro has no floor source.
    expect(asset.collection?.floorPrice).toBeUndefined();
  });

  it('returns an empty list for an address holding no NFTs', async () => {
    const assets = await fetchStacksNfts(OWNER, {
      fetchImpl: makeFetch({ holdings: { limit: 200, offset: 0, total: 0, results: [] } }),
      detectType,
    });
    expect(assets).toEqual([]);
  });

  it('drops a token when both metadata sources fail (one bad token never fails the address)', async () => {
    const assets = await fetchStacksNfts(OWNER, {
      fetchImpl: makeFetch({ holdings: holdingsFixture, gamma: 'reject', hiro: 'reject' }),
      detectType,
    });
    expect(assets).toEqual([]);
  });
});

describe('identifier helpers on unusual input', () => {
  it('keeps the whole id as the contract when there is no asset name', () => {
    expect(parseAssetIdentifier('SP000.contract')).toEqual({
      contractId: 'SP000.contract',
      assetName: '',
    });
  });

  it('returns the repr unchanged when it carries no digits', () => {
    expect(tokenIdFromRepr('none')).toBe('none');
  });

  it('accepts a numeric floor and trims a whole-STX amount', () => {
    expect(normalizeStxFloor(2_000_000)).toEqual({ amount: '2', symbol: 'STX' });
  });

  it('returns undefined for a floor that is not a number', () => {
    expect(normalizeStxFloor('abc')).toBeUndefined();
  });
});

describe('parseHiroMetadata', () => {
  it('returns null for a payload that fails validation', () => {
    expect(parseHiroMetadata({ metadata: { name: 42 } })).toBeNull();
  });

  it('falls back to the cached image, then the token URI, for media', () => {
    expect(parseHiroMetadata({ metadata: { cached_image: 'https://c/img.png' } })?.mediaUrl).toBe(
      'https://c/img.png'
    );
    expect(parseHiroMetadata({ token_uri: 'ipfs://Qm/1.json' })?.mediaUrl).toBe('ipfs://Qm/1.json');
  });

  it('drops attributes without a value and defaults a missing trait name', () => {
    const meta = parseHiroMetadata({
      metadata: { attributes: [{ value: 'Gold' }, { trait_type: 'Hat' }] },
    });

    expect(meta?.attributes).toEqual([{ trait: '', value: 'Gold' }]);
  });

  it('leaves attributes undefined when none survive', () => {
    const meta = parseHiroMetadata({ metadata: { attributes: [{ trait_type: 'Hat' }] } });

    expect(meta).not.toBeNull();
    expect(meta?.attributes).toBeUndefined();
  });
});

describe('parseGammaMetadata', () => {
  it('returns null for a payload that fails validation', () => {
    expect(parseGammaMetadata({ name: 1 })).toBeNull();
  });

  it('reads the fallback fields when the preferred ones are missing', () => {
    expect(
      parseGammaMetadata({
        title: 'Title',
        image_url: 'https://g/image.png',
        mime_type: 'image/png',
        collection_name: 'Guild',
        collection: { floor: '1.5' },
        rank: 7,
      })
    ).toEqual({
      name: 'Title',
      description: undefined,
      mediaUrl: 'https://g/image.png',
      contentType: 'image/png',
      collectionName: 'Guild',
      floorPrice: { amount: '1.5', symbol: 'STX' },
      totalItems: undefined,
      rarityRank: 7,
    });
  });

  it('reads a top-level floor and the bare image field', () => {
    const meta = parseGammaMetadata({ image: 'https://g/bare.png', floor_price: 500_000 });

    expect(meta).toMatchObject({
      mediaUrl: 'https://g/bare.png',
      floorPrice: { amount: '0.5', symbol: 'STX' },
    });
  });

  it('leaves the floor undefined when none is reported', () => {
    const meta = parseGammaMetadata({});

    expect(meta).not.toBeNull();
    expect(meta?.floorPrice).toBeUndefined();
  });
});

describe('buildStacksNftAsset', () => {
  const deps = {
    gateway: 'https://gw.example/ipfs/',
    detectType: async () => 'image/png',
  };
  const base = {
    contractId: 'SP000.contract',
    tokenId: '1',
    owner: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
  };

  it('drops a token with no media', async () => {
    await expect(
      buildStacksNftAsset({ ...base, assetName: 'Thing', metadata: {} }, deps)
    ).resolves.toBeNull();
  });

  it('names an unnamed token after its asset and omits an empty collection', async () => {
    const asset = await buildStacksNftAsset(
      { ...base, assetName: '', metadata: { mediaUrl: 'ipfs://Qm/1.png' } },
      deps
    );

    expect(asset).toMatchObject({
      name: 'Token #1',
      media: { url: 'https://gw.example/ipfs/Qm/1.png', contentType: 'image/png' },
    });
    expect(asset?.collection).toBeUndefined();
  });

  it('names the collection after the contract when only a floor is known', async () => {
    const asset = await buildStacksNftAsset(
      {
        ...base,
        assetName: '',
        metadata: { mediaUrl: 'https://x/1.png', floorPrice: { amount: '1', symbol: 'STX' } },
      },
      deps
    );

    expect(asset?.collection).toMatchObject({ name: 'SP000.contract' });
  });

  it('keeps a collection when only the item count is known', async () => {
    const asset = await buildStacksNftAsset(
      { ...base, assetName: '', metadata: { mediaUrl: 'https://x/1.png', totalItems: 100 } },
      deps
    );

    expect(asset?.collection).toMatchObject({ name: 'SP000.contract', totalItems: 100 });
  });
});
