import { isDemoWallet } from '@/lib/demo-portfolio';
import type { Chain, Wallet } from '@stackr/models';

/**
 * Wallets whose addresses may be sent to a live API. Synthetic demo wallets
 * resolve from local fixtures and must never reach the network.
 */
export function liveWallets<T extends Pick<Wallet, 'chain' | 'address'>>(
  wallets: readonly T[]
): T[] {
  return wallets.filter((wallet) => !isDemoWallet(wallet));
}

/** The first live (non-demo) address on a chain, or an empty string. */
export function firstLiveAddress(
  wallets: readonly Pick<Wallet, 'chain' | 'address'>[],
  chain: Chain
): string {
  return liveWallets(wallets).find((wallet) => wallet.chain === chain)?.address ?? '';
}
