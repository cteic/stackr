import type { Chain, Wallet } from '@stackr/models';
import type { OwnedAddress } from '@stackr/features/safety';

/** The label a connected Bitcoin address gets: a connected wallet carries no name of its own. */
export const CONNECTED_LABEL = 'Connected wallet';

/**
 * The user's own Bitcoin addresses, read from the existing wallet state: the
 * watch-only list with its labels, then any connected Bitcoin wallet. Nothing
 * new is stored.
 */
export function ownedBitcoinAddresses(
  wallets: readonly Wallet[],
  connected: Partial<Record<Chain, string[]>>,
): OwnedAddress[] {
  const watched = wallets
    .filter(wallet => wallet.chain === 'btc')
    .map(wallet => ({ address: wallet.address, label: wallet.label }));
  const live = (connected.btc ?? []).map(address => ({ address, label: CONNECTED_LABEL }));
  return [...watched, ...live];
}
