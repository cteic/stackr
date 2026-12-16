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

const InscriptionListSchema = z.object({ items: z.array(InscriptionSchema) });

function floorPriceFromSats(sats: string | undefined): Money | undefined {
  if (sats === undefined || !/^[1-9]\d*$/.test(sats)) return undefined;
  const amount = formatBaseUnits(sats, chainMeta.btc.decimals).replace(/\.?0+$/, '');
  return { amount, symbol: 'BTC' };
}

function bareContentType(value: string | undefined): string | undefined {
  return value?.split(';')[0]?.trim().toLowerCase();
}

function toNftAsset(inscription: Inscription, owner: string): NftAsset {
  const { collectionName } = inscription;
  // A delegate inscription shows another inscription's content, so its own type can differ.
  const contentType = bareContentType(inscription.effectiveContentType ?? inscription.contentType);
  const isHttps = inscription.contentUrl.startsWith('https://');

  return parseOrThrow(
    NftAssetSchema,
    {
      chain: 'btc',
      protocol: 'ordinal',
      contractId: inscription.collectionId ?? 'ordinals',
      tokenId: inscription.id,
      name: inscription.name ?? `Inscription ${inscription.number}`,
      // Anything but https gets no type, so the card shows "No preview".
      media: { url: inscription.contentUrl, contentType: isHttps ? contentType : undefined },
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
  const res = await fetchImpl(`${ORDINALS_PROXY_PATH}/${encodeURIComponent(address)}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch Ordinals: ${res.status} ${res.statusText}`);
  }
  const { items } = parseOrThrow(
    InscriptionListSchema,
    await res.json(),
    'ordinals.fetchNfts(ingress)'
  );
  return items.map((item) => toNftAsset(item, address));
}

export const ordinalsNftAdapter: NftAdapter = {
  chain: 'btc',
  protocol: 'ordinal',
  fetchNfts: (address) => fetchOrdinals(address),
};
