'use client';

import { ChainCoin } from '@/components/chain-coin';
import { addWalletAtom, walletsAtom } from '@/lib/wallet-store';
import type { Chain, CreateWallet } from '@stackr/models';
import { Button } from '@stackr/ui';
import { useAtomValue, useSetAtom } from 'jotai';
import Link from 'next/link';

/**
 * Well-known public addresses that boot the dashboard in one click: enough to
 * light up balances, prices, and activity without asking a first-time visitor
 * to dig out an address of their own. Both are watch-only like every other
 * wallet, prefixed "Demo ·" so they read as samples, and removable from their
 * wallet cards like any other entry.
 */
export const DEMO_WALLETS: CreateWallet[] = [
  {
    label: 'Demo · vitalik.eth',
    chain: 'eth',
    address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  },
  {
    label: 'Demo · Satoshi',
    chain: 'btc',
    address: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
  },
];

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
 * the demo portfolio.
 */
export function FirstRunHero() {
  const wallets = useAtomValue(walletsAtom);
  const addWallet = useSetAtom(addWalletAtom);

  function loadDemoPortfolio() {
    const existing = new Set(wallets.map((w) => w.address.toLowerCase()));
    DEMO_WALLETS.filter((w) => !existing.has(w.address.toLowerCase())).forEach(addWallet);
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
          Track five chains alongside cash and stocks. Your watchlist stays in this browser. Start
          with a public address or explore two example wallets.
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
          <Button variant="outline" className="gap-2 border-primary/50" onClick={loadDemoPortfolio}>
            Load demo portfolio
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/stock-to-flow" className="group border bg-card p-6 hover:border-chain-btc">
          <p className="mb-3 text-xs uppercase tracking-widest text-muted-foreground">
            Compare / 01
          </p>
          <span className="text-xl font-semibold">Bitcoin stock-to-flow ↗</span>
          <p className="mt-2 text-sm text-muted-foreground">
            Compare BTC with STX, ETH and SOL across the past year.
          </p>
        </Link>
        <Link
          href="/labs/explain"
          prefetch={false}
          className="border bg-card p-6 hover:border-chain-eth"
        >
          <p className="mb-3 text-xs uppercase tracking-widest text-muted-foreground">Labs / 02</p>
          <span className="text-xl font-semibold">Explain a payment ↗</span>
          <p className="mt-2 text-sm text-muted-foreground">
            Read a Bitcoin transaction or Lightning invoice on this device.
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
