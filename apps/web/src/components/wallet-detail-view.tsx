'use client';

import { Header } from '@/components/header';
import { TokenPositions } from '@/components/token-positions';
import { TransactionList } from '@/components/transaction-list';
import { formatBalanceAmount } from '@/lib/btc-unit';
import { useActivityState, useTrackWallet } from '@/lib/controllers/activity-controller-provider';
import {
  getDemoBalance,
  getDemoPrices,
  getDemoTransactions,
  isDemoAddress,
} from '@/lib/demo-portfolio';
import { maskFiat } from '@/lib/mask-fiat';
import { btcUnitAtom, currencyAtom, hideBalanceAtom } from '@/lib/settings-store';
import { useSyntheticPriceSeeds } from '@/lib/use-synthetic-price-seeds';
import { removeWalletAtom, updateLabelAtom, walletsAtom } from '@/lib/wallet-store';
import { track } from '@stackr/analytics';
import { selectActivityByWallet } from '@stackr/controllers';
import { chainMeta, ChainSchema, validateAddress } from '@stackr/models';
import type { Chain } from '@stackr/models';
import { useBalance, usePrices } from '@stackr/queries';
import { formatFiat, supportsTokenPositions } from '@stackr/services';
import {
  AddressDisplayer,
  Button,
  Card,
  CopyButton,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
  Skeleton,
} from '@stackr/ui';
import { useAtomValue, useSetAtom } from 'jotai';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

// Shared wallet-detail UI, rendered both by the server route
// `/wallet/[chain]/[address]` (web) and the static query-param route
// Chain/address arrive as plain strings from
// whichever resolution the active build target uses.
export function WalletDetailView({
  chain: chainParam,
  address,
}: {
  chain: string;
  address: string;
}) {
  const router = useRouter();
  const chainResult = ChainSchema.safeParse(chainParam);
  const chain: Chain = chainResult.success ? chainResult.data : 'btc';
  const addressResult = chainResult.success ? validateAddress(chain, address) : null;
  const meta = chainMeta[chain];

  // Coarse, PII-free event: only the chain slug is recorded, never the
  // address being viewed.
  useEffect(() => {
    if (chainResult.success) track('chain_viewed', { chain });
  }, [chainResult.success, chain]);

  const wallets = useAtomValue(walletsAtom);
  const wallet = wallets.find((w) => w.chain === chain && w.address === address);
  const removeWallet = useSetAtom(removeWalletAtom);
  const updateLabel = useSetAtom(updateLabelAtom);
  const currency = useAtomValue(currencyAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);
  const btcUnit = useAtomValue(btcUnitAtom);
  const isDemo = chainResult.success && isDemoAddress(chain, address);
  const {
    data: liveBalance,
    isLoading: liveLoading,
    error: liveError,
  } = useBalance(chain, isDemo ? '' : address);
  const { data: livePrices } = usePrices(isDemo ? [] : [chain], currency);
  const balance = isDemo ? getDemoBalance(chain, address) : liveBalance;
  const isLoading = isDemo ? false : liveLoading;
  const error = isDemo ? null : liveError;
  const syntheticSeeds = useSyntheticPriceSeeds(isDemo ? [chain] : []);
  const prices = isDemo ? getDemoPrices([chain], currency, syntheticSeeds) : livePrices;
  const price = prices?.[0];
  const fiatValue = balance && price ? parseFloat(balance.balance) * price.fiatPrice : undefined;

  // The transaction list is a thin mirror of the ActivityController's feed,
  // sliced to this wallet. Pin the address so the feed fetches it even when the
  // wallet was reached by direct URL and is not in the store.
  const trackWallet = useTrackWallet();
  useEffect(() => {
    if (!isDemo) trackWallet({ chain, address });
  }, [trackWallet, chain, address, isDemo]);

  const activityState = useActivityState();
  const transactions = isDemo
    ? getDemoTransactions(chain, address)
    : selectActivityByWallet(activityState, address).filter(
        (activity) => activity.source === chain
      );
  const txLoading = isDemo
    ? false
    : (activityState.status === 'loading' || activityState.status === 'idle') &&
      transactions.length === 0;

  const [editLabel, setEditLabel] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);

  if (!chainResult.success) {
    return (
      <>
        <Header />
        <main className="page-shell text-center">
          <p className="text-destructive">Invalid chain: {chainParam}</p>
        </main>
      </>
    );
  }

  if (addressResult && !addressResult.valid) {
    return (
      <>
        <Header />
        <main className="page-shell text-center">
          <p className="text-destructive">Invalid address: {addressResult.error}</p>
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main className="page-shell">
        <Link
          href="/"
          className="rounded-sm text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          &larr; Back to Portfolio
        </Link>

        <div className="mt-6">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="break-all text-2xl font-bold">{wallet?.label ?? 'Wallet'}</h1>
            {wallet && (
              <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label="Edit wallet label"
                    onClick={() => setEditLabel(wallet.label)}
                  >
                    Edit
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogTitle>Edit Wallet Label</DialogTitle>
                  <DialogDescription className="mt-2">
                    Change the display name for this wallet.
                  </DialogDescription>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (editLabel.trim()) {
                        updateLabel(wallet.id, editLabel.trim());
                        setDialogOpen(false);
                      }
                    }}
                    className="mt-4 flex flex-col gap-3"
                  >
                    <Input
                      label="Label"
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      required
                    />
                    <div className="flex justify-end gap-2">
                      <DialogClose asChild>
                        <Button variant="ghost" type="button">
                          Cancel
                        </Button>
                      </DialogClose>
                      <Button type="submit">Save</Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{meta.name}</span>
            <AddressDisplayer address={address} className="text-xs text-muted-foreground" />
            <CopyButton text={address} />
          </div>
        </div>

        <Card className="mt-6 p-6">
          <div className="text-sm text-muted-foreground mb-2">Balance</div>
          {isLoading ? (
            <Skeleton width={160} height="2rem" />
          ) : error ? (
            <div className="text-base text-destructive">Failed to load balance</div>
          ) : balance ? (
            <>
              <div className="break-all text-2xl font-mono font-bold tabular-nums">
                {maskFiat(formatBalanceAmount(balance, btcUnit), hideBalance)}
              </div>
              {fiatValue !== undefined && (
                <div className="mt-1 text-sm tabular-nums text-muted-foreground">
                  {maskFiat(formatFiat(fiatValue, currency), hideBalance)}
                </div>
              )}
            </>
          ) : null}
        </Card>

        {!isDemo && supportsTokenPositions(chain) ? (
          <TokenPositions chain={chain} address={address} hideBalance={hideBalance} />
        ) : null}

        <Card className="mt-6 overflow-hidden">
          <div className="border-b p-4 text-sm text-muted-foreground">Recent Transactions</div>
          <div className="p-2">
            <TransactionList
              transactions={transactions}
              chain={chain}
              demo={isDemo}
              isLoading={txLoading}
              hideBalance={hideBalance}
            />
          </div>
        </Card>

        {wallet && (
          <Button
            variant="danger"
            onClick={() => {
              removeWallet(wallet.id);
              router.push('/');
            }}
            className="mt-8"
          >
            Remove Wallet
          </Button>
        )}
      </main>
    </>
  );
}
