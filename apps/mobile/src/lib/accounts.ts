import type { Chain, Wallet } from '@stackr/models';
import { validateAddress } from '@stackr/models';

/**
 * The wallet's account list. Under ADR 0024, all 5 chains (BTC, STX, ETH, SOL,
 * SUI) can be derived from the single local BIP-39 phrase via `@stackr/signer`.
 * When Privy embedded addresses are present they are still respected for
 * backwards compatibility; otherwise local ETH/SOL addresses fill those slots.
 */
export interface WalletAccount {
  wallet: Wallet;
  source: 'privy' | 'local';
}

export interface PendingChain {
  chain: Chain;
  reason: 'seed-not-ready';
}

export interface LocalAddresses {
  btc: string | null;
  stx: string | null;
  sui: string | null;
  eth?: string | null;
  sol?: string | null;
}

export interface AccountSources {
  ethereumAddress: string | null;
  solanaAddress: string | null;
  localAddresses: LocalAddresses;
}

export interface AccountsView {
  accounts: WalletAccount[];
  pending: PendingChain[];
}

const LOCAL_CHAINS = ['btc', 'stx', 'sui'] as const;

interface WalletIdentity {
  id: string;
  createdAt: string;
}

/**
 * Pure assembly: id/timestamp generation is injected so the mapping is
 * deterministic under test. Addresses are validated with the models-layer
 * validators before becoming rows — a malformed address from any upstream is
 * dropped rather than queried.
 */
export function buildAccountsView(
  sources: AccountSources,
  makeIdentity: () => WalletIdentity
): AccountsView {
  const accounts: WalletAccount[] = [];

  const resolvedEth = sources.ethereumAddress ?? sources.localAddresses.eth ?? null;
  const resolvedEthSource: WalletAccount['source'] =
    sources.ethereumAddress !== null ? 'privy' : 'local';

  const resolvedSol = sources.solanaAddress ?? sources.localAddresses.sol ?? null;
  const resolvedSolSource: WalletAccount['source'] =
    sources.solanaAddress !== null ? 'privy' : 'local';

  // Preserve Privy-first order when Privy wallets are active (matches existing
  // expectations); use BTC-first, STX-second order in pure local BIP-39 mode.
  const isPureLocal = sources.ethereumAddress === null && sources.solanaAddress === null;

  const candidates: Array<{
    chain: Chain;
    address: string | null;
    label: string;
    source: WalletAccount['source'];
  }> = isPureLocal
    ? [
        { chain: 'btc', address: sources.localAddresses.btc, label: 'Bitcoin', source: 'local' },
        { chain: 'stx', address: sources.localAddresses.stx, label: 'Stacks', source: 'local' },
        { chain: 'eth', address: resolvedEth, label: 'Ethereum', source: 'local' },
        { chain: 'sol', address: resolvedSol, label: 'Solana', source: 'local' },
        { chain: 'sui', address: sources.localAddresses.sui, label: 'Sui', source: 'local' },
      ]
    : [
        {
          chain: 'eth',
          address: resolvedEth,
          label: 'Ethereum',
          source: resolvedEthSource,
        },
        {
          chain: 'sol',
          address: resolvedSol,
          label: 'Solana',
          source: resolvedSolSource,
        },
        { chain: 'btc', address: sources.localAddresses.btc, label: 'Bitcoin', source: 'local' },
        { chain: 'stx', address: sources.localAddresses.stx, label: 'Stacks', source: 'local' },
        { chain: 'sui', address: sources.localAddresses.sui, label: 'Sui', source: 'local' },
      ];

  for (const candidate of candidates) {
    if (candidate.address === null) continue;
    const result = validateAddress(candidate.chain, candidate.address);
    if (!result.valid) continue;
    const identity = makeIdentity();
    accounts.push({
      source: candidate.source,
      wallet: {
        id: identity.id,
        createdAt: identity.createdAt,
        chain: candidate.chain,
        address: candidate.address,
        label: candidate.label,
      },
    });
  }

  const pending: PendingChain[] = LOCAL_CHAINS.filter(
    (chain) => sources.localAddresses[chain] === null
  ).map((chain) => ({ chain, reason: 'seed-not-ready' }));

  return { accounts, pending };
}
