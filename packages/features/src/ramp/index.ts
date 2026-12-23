import { validateAddress, type Chain } from '@stackr/models';

/**
 * Buying crypto through Swapped Ramp, shared by every stackr surface.
 *
 * The checkout itself lives on the web app's /buy page, which holds the signing
 * route. The extension and the native app do not embed it: they open /buy with
 * the asset and receiving address in the query, built here, so all three
 * surfaces offer the same assets and the same checkout.
 */
export interface RampAsset {
  /** Swapped `currencyCode`, always the network-suffixed form so the network is never implied. */
  readonly code: string;
  readonly label: string;
  /** The stackr chain whose addresses can receive this asset. */
  readonly chain: Chain;
}

/**
 * Only assets Swapped lists for purchase on a chain stackr tracks. Swapped does
 * not list STX or SUI, so those chains have no entry.
 */
export const RAMP_ASSETS: readonly RampAsset[] = [
  { code: 'BTC_BITCOIN', label: 'BTC', chain: 'btc' },
  { code: 'ETH_ETHEREUM', label: 'ETH', chain: 'eth' },
  { code: 'SOL_SOLANA', label: 'SOL', chain: 'sol' },
  { code: 'USDC_ETHEREUM', label: 'USDC (Ethereum)', chain: 'eth' },
  { code: 'USDC_SOLANA', label: 'USDC (Solana)', chain: 'sol' },
];

export function findRampAsset(code: string): RampAsset | undefined {
  return RAMP_ASSETS.find((asset) => asset.code === code);
}

/** The asset a "Buy" button on a chain offers first: its native coin. Undefined when Swapped has none. */
export function defaultRampAssetForChain(chain: Chain): RampAsset | undefined {
  return RAMP_ASSETS.find((asset) => asset.chain === chain);
}

export const BUY_PAGE_PATH = '/buy';
export const BUY_ASSET_PARAM = 'asset';
export const BUY_ADDRESS_PARAM = 'address';

export interface BuyLink {
  asset: RampAsset;
  address: string;
}

/**
 * The /buy URL that opens the checkout for one asset and one receiving address.
 * Returns undefined when the asset is not in the list, or the address is not
 * valid for the listed asset's chain, so a caller cannot hand a user a link
 * that the page would refuse. The list decides the chain, as it does when the
 * page reads the link back, not the chain on the object passed in.
 */
export function buildBuyUrl(siteOrigin: string, { asset, address }: BuyLink): string | undefined {
  const listed = findRampAsset(asset.code);
  if (!listed) return undefined;
  const trimmed = address.trim();
  if (!validateAddress(listed.chain, trimmed).valid) return undefined;
  const url = new URL(BUY_PAGE_PATH, siteOrigin);
  url.searchParams.set(BUY_ASSET_PARAM, listed.code);
  url.searchParams.set(BUY_ADDRESS_PARAM, trimmed);
  return url.toString();
}

/**
 * Read a /buy query back into an asset and an address. Either may be missing or
 * wrong, since anyone can write a link: an unknown asset is dropped, and an
 * address is kept only when it is valid for the asset's chain.
 */
export function parseBuyQuery(params: URLSearchParams): Partial<BuyLink> {
  const asset = findRampAsset(params.get(BUY_ASSET_PARAM) ?? '');
  if (!asset) return {};
  const address = params.get(BUY_ADDRESS_PARAM)?.trim() ?? '';
  return validateAddress(asset.chain, address).valid ? { asset, address } : { asset };
}

/** Where the checkout lives. The extension and the native app link here. */
export const STACKR_SITE_ORIGIN = 'https://stackr.ie';

/**
 * The /buy link a "Buy" button beside a receive address opens: the chain's
 * native coin, delivered to that address. Undefined when Swapped does not sell
 * on the chain, so the caller shows no button.
 */
export function buyUrlForChain(
  chain: Chain,
  address: string,
  siteOrigin: string = STACKR_SITE_ORIGIN
): string | undefined {
  const asset = defaultRampAssetForChain(chain);
  return asset ? buildBuyUrl(siteOrigin, { asset, address }) : undefined;
}
