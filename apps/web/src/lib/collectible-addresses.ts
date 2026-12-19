import type { Chain, Wallet } from '@stackr/models';
import type { NftAddressesByChain } from '@stackr/queries';

/** Chains with a registered NFT adapter today: Stacks SIP-9 and Bitcoin Ordinals. */
export const NFT_SUPPORTED_CHAINS: readonly Chain[] = ['stx', 'btc'];

export function buildCollectibleAddresses(
  wallets: readonly Wallet[],
  connectedAddresses: Partial<Record<Chain, string[]>> = {}
): NftAddressesByChain {
  const addressesByChain: NftAddressesByChain = {};
  for (const chain of NFT_SUPPORTED_CHAINS) {
    const watched = wallets
      .filter((wallet) => wallet.chain === chain)
      .map((wallet) => wallet.address);
    const connected = connectedAddresses[chain] ?? [];
    const unique = [...new Set([...watched, ...connected])];
    if (unique.length > 0) {
      addressesByChain[chain] = unique;
    }
  }
  return addressesByChain;
}

export function hasCollectibleAddresses(addressesByChain: NftAddressesByChain): boolean {
  return Object.values(addressesByChain).some(
    (addresses) => addresses !== undefined && addresses.length > 0
  );
}
