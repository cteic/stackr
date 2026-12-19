import { DEMO_BTC_ADDRESS, DEMO_STX_ADDRESS, isDemoWallet } from '@/lib/demo-portfolio';
import type { NftAsset, Wallet } from '@stackr/models';

/**
 * Synthetic collectibles for the demo portfolio. Media are inline SVG data
 * URIs, so showing them makes no network request.
 */

function demoArt(background: string, accent: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="${background}"/><circle cx="100" cy="88" r="46" fill="${accent}"/><text x="100" y="172" font-family="monospace" font-size="20" fill="#ffffff" text-anchor="middle">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const DEMO_STX_COLLECTIBLES: NftAsset[] = [
  {
    chain: 'stx',
    protocol: 'sip9',
    contractId: `${DEMO_STX_ADDRESS}.demo-explorers`,
    tokenId: '7',
    name: 'Demo · Explorer #7',
    media: { url: demoArt('#1e1b4b', '#5546ff', 'DEMO #7'), contentType: 'image/svg+xml' },
    collection: {
      name: 'Demo collection',
      floorPrice: { amount: '120', symbol: 'STX' },
    },
    owner: DEMO_STX_ADDRESS,
  },
  {
    chain: 'stx',
    protocol: 'sip9',
    contractId: `${DEMO_STX_ADDRESS}.demo-explorers`,
    tokenId: '42',
    name: 'Demo · Explorer #42',
    media: { url: demoArt('#0f172a', '#22d3ee', 'DEMO #42'), contentType: 'image/svg+xml' },
    collection: {
      name: 'Demo collection',
      floorPrice: { amount: '120', symbol: 'STX' },
    },
    owner: DEMO_STX_ADDRESS,
  },
];

const DEMO_BTC_COLLECTIBLES: NftAsset[] = [
  {
    chain: 'btc',
    protocol: 'ordinal',
    contractId: 'ordinals',
    tokenId: `${'de'.repeat(32)}i0`,
    name: 'Demo · Inscription 1',
    media: { url: demoArt('#1c1917', '#f7931a', 'DEMO'), contentType: 'image/svg+xml' },
    collection: { name: 'Demo inscriptions' },
    owner: DEMO_BTC_ADDRESS,
  },
];

/** True when the list holds a demo wallet that has demo collectibles. */
export function hasDemoCollectibles(
  wallets: readonly Pick<Wallet, 'chain' | 'address'>[]
): boolean {
  return getDemoCollectibles(wallets).length > 0;
}

/** Demo collectibles for the demo wallets in the list, or none. */
export function getDemoCollectibles(
  wallets: readonly Pick<Wallet, 'chain' | 'address'>[]
): NftAsset[] {
  const demo = wallets.filter((wallet) => isDemoWallet(wallet));
  const hasDemoStx = demo.some((wallet) => wallet.chain === 'stx');
  const hasDemoBtc = demo.some((wallet) => wallet.chain === 'btc');
  return [
    ...(hasDemoStx ? DEMO_STX_COLLECTIBLES : []),
    ...(hasDemoBtc ? DEMO_BTC_COLLECTIBLES : []),
  ];
}
