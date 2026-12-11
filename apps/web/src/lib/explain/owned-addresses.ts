import type { OwnedAddress } from '@stackr/features/safety';
import type { Chain, Wallet } from '@stackr/models';

export const CONNECTED_LABEL = 'Connected wallet';

export function ownedBitcoinAddresses(
  wallets: readonly Wallet[],
  connected: Partial<Record<Chain, string[]>>
): OwnedAddress[] {
  const watched = wallets
    .filter((wallet) => wallet.chain === 'btc')
    .map((wallet) => ({ address: wallet.address, label: wallet.label }));
  const live = (connected.btc ?? []).map((address) => ({ address, label: CONNECTED_LABEL }));
  return [...watched, ...live];
}
