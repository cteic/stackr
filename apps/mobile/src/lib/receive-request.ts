import { ChainSchema, type Chain, type Wallet } from '@stackr/models';

import type { WalletAccount } from './accounts';

export type ReceiveRequest =
  { ok: true; chain: Chain; address: string } | { ok: false; error: string };

/**
 * Resolve the Receive screen's address from addresses already saved on this
 * device. The route is reachable by deep link, so its params only select an
 * entry, an owned chain or a watched wallet's id, and never carry an address.
 */
export function resolveReceiveRequest(
  rawChain: unknown,
  accounts: readonly WalletAccount[],
  watched?: { id: unknown; wallets: readonly Wallet[] }
): ReceiveRequest {
  if (watched !== undefined && watched.id !== undefined) {
    const wallet = watched.wallets.find(({ id }) => id === watched.id);
    return wallet === undefined
      ? { ok: false, error: 'That address is not in your watch list.' }
      : { ok: true, chain: wallet.chain, address: wallet.address };
  }
  const chain = ChainSchema.safeParse(Array.isArray(rawChain) ? rawChain[0] : rawChain);
  if (!chain.success) {
    return { ok: false, error: 'The requested chain is missing or unsupported.' };
  }
  const account = accounts.find(({ wallet }) => wallet.chain === chain.data);
  if (account === undefined) {
    return { ok: false, error: 'This wallet has no address for that network yet.' };
  }
  return { ok: true, chain: chain.data, address: account.wallet.address };
}
