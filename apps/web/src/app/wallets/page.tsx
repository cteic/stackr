'use client';

import { ChainCoin } from '@/components/chain-coin';
import { Header } from '@/components/header';
import { formatBalanceAmount } from '@/lib/btc-unit';
import {
  buildConnectedWallets,
  connectedAddressKeys,
  isConnectedWallet,
} from '@/lib/connected-wallets';
import { getDemoBalance, isDemoWallet } from '@/lib/demo-portfolio';
import { maskFiat } from '@/lib/mask-fiat';
import { btcUnitAtom, hideBalanceAtom } from '@/lib/settings-store';
import { walletHref } from '@/lib/wallet-href';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import { chainMeta } from '@stackr/models';
import type { Balance, Wallet } from '@stackr/models';
import { useBalances } from '@stackr/queries';
import { Badge, Button, Skeleton } from '@stackr/ui';
import { useAtomValue } from 'jotai';
import Link from 'next/link';

interface WalletStatus {
  /** The status in a word or two, shown as a badge. */
  label: 'Watch-only' | 'Connected';
  /** What that means for this row, in a sentence. */
  note: string;
}

function walletStatus(saved: boolean, connected: boolean): WalletStatus {
  if (!connected) {
    return { label: 'Watch-only', note: 'Saved in this browser. Read from its public address.' };
  }
  if (saved) {
    return { label: 'Connected', note: 'Connected now, and saved to your watch list.' };
  }
  return {
    label: 'Connected',
    note: 'Connected for this session only. It is not saved to your watch list.',
  };
}

interface ResolvedBalance {
  balance?: Balance;
  isLoading: boolean;
  isError: boolean;
}

interface WalletRowProps {
  wallet: Wallet;
  status: WalletStatus;
  demo: boolean;
  resolved: ResolvedBalance;
  amount: string | null;
}

function WalletAmount({ resolved, amount }: Pick<WalletRowProps, 'resolved' | 'amount'>) {
  if (resolved.isLoading) return <Skeleton width={96} height="1.25em" />;
  if (amount !== null) {
    return <span className="font-mono text-sm tabular-nums text-foreground">{amount}</span>;
  }
  if (resolved.isError) {
    return <span className="text-xs text-muted-foreground">Couldn&apos;t load balance</span>;
  }
  return <span className="text-sm text-muted-foreground">-</span>;
}

function WalletRow({ wallet, status, demo, resolved, amount }: WalletRowProps) {
  return (
    <li>
      <Link
        href={walletHref(wallet.chain, wallet.address)}
        className="flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:flex-row sm:items-center sm:justify-between"
      >
        <span className="flex min-w-0 items-start gap-3">
          <ChainCoin chain={wallet.chain} size={32} label={`${wallet.chain.toUpperCase()} icon`} />
          <span className="flex min-w-0 flex-col gap-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                {wallet.label}
              </span>
              <Badge variant={status.label === 'Connected' ? 'info' : 'default'}>
                {status.label}
              </Badge>
              {demo && <Badge variant="warning">Demo</Badge>}
            </span>
            <span className="text-xs text-muted-foreground">{chainMeta[wallet.chain].name}</span>
            <span className="break-all font-mono text-xs text-secondary-foreground">
              {wallet.address}
            </span>
            <span className="text-xs text-muted-foreground">
              {demo
                ? 'Sample wallet with a fictional balance. Nothing is read from a network.'
                : status.note}
            </span>
          </span>
        </span>
        <span className="shrink-0 break-all sm:text-right">
          <WalletAmount resolved={resolved} amount={amount} />
        </span>
      </Link>
    </li>
  );
}

function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}

export default function WalletsPage() {
  const wallets = useAtomValue(walletsAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);
  const btcUnit = useAtomValue(btcUnitAtom);

  // The same set the dashboard shows: the saved watch list, then connected
  // addresses that are not already on it. This page only reads that set. It
  // never writes a connected address into the saved list.
  const connectedWallets = buildConnectedWallets(wallets, connectedAddresses);
  const allWallets = [...wallets, ...connectedWallets];
  const connectedKeys = connectedAddressKeys(connectedAddresses);
  const savedIds = new Set(wallets.map(({ id }) => id));

  const liveWallets = allWallets.filter((wallet) => !isDemoWallet(wallet));
  const liveIndexById = new Map(liveWallets.map((wallet, index) => [wallet.id, index]));
  const liveBalanceQueries = useBalances(liveWallets);

  function resolve(wallet: Wallet): ResolvedBalance {
    if (isDemoWallet(wallet)) {
      return {
        balance: getDemoBalance(wallet.chain, wallet.address),
        isLoading: false,
        isError: false,
      };
    }
    const index = liveIndexById.get(wallet.id);
    const query = index === undefined ? undefined : liveBalanceQueries[index];
    return {
      balance: query?.data,
      isLoading: query?.isLoading ?? false,
      isError: query?.isError ?? false,
    };
  }

  const connectedCount = allWallets.filter((wallet) =>
    isConnectedWallet(connectedKeys, wallet)
  ).length;

  return (
    <>
      <Header />
      <main className="page-shell flex flex-1 flex-col">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold">Wallets</h1>
            {allWallets.length > 0 && (
              <p className="mt-1 text-sm text-muted-foreground">
                {plural(allWallets.length, 'wallet')} · {String(allWallets.length - connectedCount)}{' '}
                watch-only · {String(connectedCount)} connected
              </p>
            )}
          </div>
          <div className="flex gap-2">
            {allWallets.length > 0 && (
              <Button asChild variant="outline" size="sm">
                <Link href="/activity">View activity</Link>
              </Button>
            )}
            <Button asChild size="sm">
              <Link href="/wallet/add">+ Wallet</Link>
            </Button>
          </div>
        </div>

        {allWallets.length === 0 ? (
          <div className="w-full rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground">
            <p className="mb-2 text-base">No wallets yet</p>
            <p className="text-sm">
              Paste a public address to watch it. No keys, no sign-up.{' '}
              <Link
                href="/wallet/add"
                className="rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                Add a wallet
              </Link>
            </p>
          </div>
        ) : (
          <ul aria-label="Wallets" className="flex flex-col gap-3">
            {allWallets.map((wallet) => {
              const resolved = resolve(wallet);
              return (
                <WalletRow
                  key={wallet.id}
                  wallet={wallet}
                  status={walletStatus(
                    savedIds.has(wallet.id),
                    isConnectedWallet(connectedKeys, wallet)
                  )}
                  demo={isDemoWallet(wallet)}
                  resolved={resolved}
                  amount={
                    resolved.balance
                      ? maskFiat(formatBalanceAmount(resolved.balance, btcUnit), hideBalance)
                      : null
                  }
                />
              );
            })}
          </ul>
        )}

        <p className="mt-6 text-xs text-muted-foreground">
          Watching reads a public address. It needs no signature and cannot move funds.
        </p>
      </main>
    </>
  );
}
