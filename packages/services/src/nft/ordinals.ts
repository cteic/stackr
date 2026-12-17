import { chainMeta, NftAssetSchema, type Money, type NftAsset } from '@stackr/models';
import { z } from 'zod';

import { assertValidAddress } from '../address-guard.js';
import { formatBaseUnits } from '../base-units.js';
import type { NftAdapter } from '../ports.js';
import { parseOrThrow } from '../validate.js';

/**
 * Bitcoin Ordinals adapter. Reads go through a same-origin route because the
 * provider needs a key, which must stay on the server. The response shape is
 * modelled from the provider's published schema.
 */
export const ORDINALS_PROXY_PATH = '/api/ordinals';
export const ORDINALS_PAGE_LIMIT = 60;
export const ORDINALS_MAX_PAGES = 10;

const INSCRIPTION_ID_PATTERN = /^[0-9a-f]{64}i\d+$/i;

const InscriptionSchema = z.object({
  id: z.string().min(1),
  number: z.number().int(),
  name: z.string().optional(),
  contentType: z.string().optional(),
  effectiveContentType: z.string().optional(),
  contentUrl: z.string(),
  collectionId: z.string().optional(),
  collectionName: z.string().optional(),
  collectionFloorPrice: z.object({ valueInSats: z.string().optional() }).optional(),
});

type Inscription = z.infer<typeof InscriptionSchema>;

const InscriptionListSchema = z.object({
  items: z.array(InscriptionSchema),
  total: z.number().int().nonnegative().optional(),
  offset: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().optional(),
  configured: z.boolean().optional(),
});

export function isOrdinalInscriptionId(value: string): boolean {
  return INSCRIPTION_ID_PATTERN.test(value);
}

function floorPriceFromSats(sats: string | undefined): Money | undefined {
  if (sats === undefined || !/^[1-9]\d*$/.test(sats)) return undefined;
  const amount = formatBaseUnits(sats, chainMeta.btc.decimals).replace(/\.?0+$/, '');
  return { amount, symbol: 'BTC' };
}

function bareContentType(value: string | undefined): string | undefined {
  return value?.split(';')[0]?.trim().toLowerCase();
}

export function isTextPreviewContentType(contentType: string | undefined): boolean {
  const type = bareContentType(contentType);
  if (!type || type === 'text/html' || type === 'application/xhtml+xml') {
    return false;
  }
  if (type.startsWith('text/')) {
    return true;
  }
  return type === 'application/json' || (type.startsWith('application/') && type.endsWith('+json'));
}

function toNftAsset(inscription: Inscription, owner: string): NftAsset {
  const { collectionName } = inscription;
  // A delegate inscription shows another inscription's content, so its own type can differ.
  const contentType = bareContentType(inscription.effectiveContentType ?? inscription.contentType);
  const isHttps = inscription.contentUrl.startsWith('https://');
  // Anything but https gets no type, so the card shows "No preview".
  const resolvedContentType = isHttps ? contentType : undefined;
  const previewUrl =
    resolvedContentType !== undefined &&
    isTextPreviewContentType(resolvedContentType) &&
    isOrdinalInscriptionId(inscription.id)
      ? `${ORDINALS_PROXY_PATH}/content/${encodeURIComponent(inscription.id)}`
      : undefined;

  return parseOrThrow(
    NftAssetSchema,
    {
      chain: 'btc',
      protocol: 'ordinal',
      contractId: inscription.collectionId ?? 'ordinals',
      tokenId: inscription.id,
      name: inscription.name ?? `Inscription ${inscription.number}`,
      media:
        previewUrl === undefined
          ? { url: inscription.contentUrl, contentType: resolvedContentType }
          : { url: inscription.contentUrl, contentType: resolvedContentType, previewUrl },
      collection:
        collectionName === undefined
          ? undefined
          : {
              name: collectionName,
              floorPrice: floorPriceFromSats(inscription.collectionFloorPrice?.valueInSats),
            },
      owner,
    },
    'ordinals.fetchNfts(egress)'
  );
}

export async function fetchOrdinals(
  address: string,
  fetchImpl: typeof fetch = fetch
): Promise<NftAsset[]> {
  assertValidAddress('btc', address);
  const encodedAddress = encodeURIComponent(address);
  const seenIds = new Set<string>();
  const assets: NftAsset[] = [];
  let offset = 0;

  for (let page = 0; page < ORDINALS_MAX_PAGES; page += 1) {
    const url = `${ORDINALS_PROXY_PATH}/${encodedAddress}?offset=${offset}&limit=${ORDINALS_PAGE_LIMIT}`;
    const res = await fetchImpl(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch Ordinals: ${res.status} ${res.statusText}`);
    }

    const { items, total, configured } = parseOrThrow(
      InscriptionListSchema,
      await res.json(),
      'ordinals.fetchNfts(ingress)'
    );
    if (configured === false) {
      throw new Error('Bitcoin Ordinals indexer is not configured');
    }
    if (items.length === 0) break;

    let addedThisPage = 0;
    for (const item of items) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      assets.push(toNftAsset(item, address));
      addedThisPage += 1;
    }

    offset += items.length;
    if (addedThisPage === 0) break;

    if (total !== undefined) {
      if (offset >= total) break;
    } else if (items.length < ORDINALS_PAGE_LIMIT) {
      break;
    }
  }

  return assets;
}

export const ordinalsNftAdapter: NftAdapter = {
  chain: 'btc',
  protocol: 'ordinal',
  fetchNfts: (address) => fetchOrdinals(address),
};
