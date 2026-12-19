import { ChainSchema, type Chain } from '@stackr/models';

import type { WalletAccount } from './accounts';

export type ReceiveRequest =
  { ok: true; chain: Chain; address: string } | { ok: false; error: string };

/**
 * Resolve the Receive screen's address from this wallet's own accounts. The
 * route is reachable by deep link, so its params choose a chain and nothing
 * else: an address in the link must never be shown as the user's own.
 */
export function resolveReceiveRequest(
  rawChain: unknown,
  accounts: readonly WalletAccount[]
): ReceiveRequest {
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
