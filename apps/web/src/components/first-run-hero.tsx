'use client';

import { ChainCoin } from '@/components/chain-coin';
import {
  DEMO_CASH_HOLDING,
  DEMO_GOLD_HOLDING,
  DEMO_WALLETS,
  isDemoHolding,
} from '@/lib/demo-portfolio';
import { addCashHoldingAtom, addGoldHoldingAtom, holdingsAtom } from '@/lib/holdings-store';
import { addWalletAtom, walletsAtom } from '@/lib/wallet-store';
import type { Chain } from '@stackr/models';
import { Button } from '@stackr/ui';
import { useAtomValue, useSetAtom } from 'jotai';
import Link from 'next/link';

export { DEMO_WALLETS };

const CHAINS: { chain: Chain; name: string }[] = [
  { chain: 'btc', name: 'Bitcoin' },
  { chain: 'eth', name: 'Ethereum' },
  { chain: 'sol', name: 'Solana' },
  { chain: 'stx', name: 'Stacks' },
  { chain: 'sui', name: 'Sui' },
];

/**
 * First-run state for the dashboard: shown instead of the portfolio when the
 * user has no wallets and no holdings. Says what Stackr is, why it's
 * different, and offers three ways in — add a wallet, add a holding, or load
 * the synthetic demo portfolio.
 */
export function FirstRunHero() {
  const wallets = useAtomValue(walletsAtom);
  const holdings = useAtomValue(holdingsAtom);
  const addWallet = useSetAtom(addWalletAtom);
  const addCashHolding = useSetAtom(addCashHoldingAtom);
  const addGoldHolding = useSetAtom(addGoldHoldingAtom);

  function loadDemoPortfolio() {
    const existing = new Set(wallets.map((w) => `${w.chain}:${w.address.toLowerCase()}`));
    DEMO_WALLETS.filter((w) => !existing.has(`${w.chain}:${w.address.toLowerCase()}`)).forEach(
      addWallet
    );

    const hasDemoCash = holdings.some((h) => h.type === 'cash' && isDemoHolding(h));
    if (!hasDemoCash) addCashHolding(DEMO_CASH_HOLDING);

    const hasDemoGold = holdings.some((h) => h.type === 'gold' && isDemoHolding(h));
    if (!hasDemoGold) addGoldHolding(DEMO_GOLD_HOLDING);
  }

  return (
    <section aria-label="Get started" className="flex flex-col gap-3">
      <div className="relative overflow-hidden border bg-card rounded-lg px-6 py-10 md:px-10 md:py-12 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent),transparent_65%)]">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">
          Watch-only · Self-custody
        </p>
        <h2 className="mt-4 max-w-2xl text-3xl md:text-5xl font-bold tracking-tight text-balance">
          Everything you stack, on one screen.
        </h2>
        <p className="mt-4 max-w-xl text-sm md:text-base text-muted-foreground leading-relaxed">
          Paste an address to watch it — balances, activity, liquidation health, and collectibles
          across five chains, next to cash, stocks, and gold. No account, no custody: your watchlist
          stays in this browser.
        </p>

        <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2" aria-label="Supported chains">
          {CHAINS.map(({ chain, name }) => (
            <li key={chain} className="flex items-center gap-2">
              <ChainCoin chain={chain} size={22} />
              <span className="font-mono text-xs text-muted-foreground">{name}</span>
            </li>
          ))}
        </ul>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button asChild>
            <Link href="/wallet/add">Add a wallet</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/holdings/add">Add a holding</Link>
          </Button>
          <Button variant="outline" className="border-primary/50" onClick={loadDemoPortfolio}>
            Load demo portfolio
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/market"
          className="group border bg-card rounded-lg p-6 transition-colors hover:border-chain-btc"
        >
          <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-chain-btc">
            Charts · Live book
          </p>
          <span className="text-lg font-semibold text-foreground">
            Order book, Heikin Ashi &amp; Stock-to-Flow &rarr;
          </span>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            Real-time Kraken depth, technical studies, and Bitcoin&apos;s logarithmic stock-to-flow
            curve.
          </p>
        </Link>
        <Link
          href="/labs/explain"
          prefetch={false}
          className="group border bg-card rounded-lg p-6 transition-colors hover:border-chain-eth"
        >
          <p className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-chain-eth">
            Labs · Local WASM
          </p>
          <span className="text-lg font-semibold text-foreground">Explain a payment &rarr;</span>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            Decode a Lightning invoice or raw Bitcoin transaction on this device — zero data leaves
            your tab.
          </p>
        </Link>
      </div>

      <div className="border bg-card rounded-lg px-6 py-5 md:px-10">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-warning">
          Liquidation health
        </p>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground leading-relaxed">
          Borrowing on Aave, Kamino, or Granite? Check how close supported loans are to liquidation.
          Stackr also detects Zest V2 positions on Stacks without estimating their liquidation risk.
        </p>
      </div>
    </section>
  );
}
