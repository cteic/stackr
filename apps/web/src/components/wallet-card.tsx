'use client';

import { ChainCoin } from '@/components/chain-coin';
import { formatBalanceAmount } from '@/lib/btc-unit';
import { isDemoWallet } from '@/lib/demo-portfolio';
import { useEnsName } from '@/lib/ens-queries';
import { isEthAddress } from '@/lib/eth-address';
import { maskFiat } from '@/lib/mask-fiat';
import type { BtcUnit } from '@/lib/settings-store';
import { walletHref } from '@/lib/wallet-href';
import { createPortfolioRowView } from '@stackr/features';
import type { Balance, Currency, Price, Wallet } from '@stackr/models';
import { Badge, ItemLayout, Skeleton } from '@stackr/ui';
import Link from 'next/link';

import { Sparkline } from '@cteic/charts/react';

interface WalletCardProps {
  wallet: Wallet;
  balance?: Balance;
  isLoading?: boolean;
  isError?: boolean;
  price?: Price;
  sparklineData?: number[];
  currency?: Currency;
  connected?: boolean;
  hideBalance?: boolean;
  btcUnit?: BtcUnit;
}

export function WalletCard({
  wallet,
  balance,
  isLoading,
  isError = false,
  price,
  sparklineData,
  currency = 'usd',
  connected = false,
  hideBalance = false,
  btcUnit = 'btc',
}: WalletCardProps) {
  const view = createPortfolioRowView({
    wallet,
    balance,
    price,
    settings: { currency, hideBalance },
  });

  // Skip live ENS RPC lookups for synthetic demo addresses.
  const { data: ensName } = useEnsName(
    !isDemoWallet(wallet) && wallet.chain === 'eth' && isEthAddress(wallet.address)
      ? wallet.address
      : undefined
  );

  return (
    <Link
      href={walletHref(wallet.chain, wallet.address)}
      className="block rounded-lg border bg-card p-4 transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <div className="flex items-center gap-2.5 sm:gap-3">
        <ChainCoin chain={wallet.chain} size={32} label={`${wallet.chain.toUpperCase()} icon`} />
        <ItemLayout
          className="min-w-0 gap-2 max-sm:flex-col max-sm:[&>div]:max-w-full max-sm:[&>div]:items-start [overflow-wrap:anywhere]"
          titleLeft={
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-foreground">{view.title}</span>
              {connected && <Badge variant="info">Connected</Badge>}
            </div>
          }
          captionLeft={
            <span className="text-xs text-muted-foreground">
              {view.chainName} &middot;{' '}
              <span className="font-mono">{ensName ?? view.truncatedAddress}</span>
            </span>
          }
          titleRight={
            isLoading ? (
              <Skeleton width={80} height="1.25em" />
            ) : balance ? (
              <div className="flex items-center gap-2.5">
                {sparklineData && sparklineData.length >= 2 && (
                  <span className="hidden sm:block" title="Asset price · 7 days">
                    <Sparkline data={sparklineData} width={60} height={20} strokeWidth={1.25} />
                  </span>
                )}
                <span className="font-mono text-sm tabular-nums text-foreground">
                  {maskFiat(formatBalanceAmount(balance, btcUnit), hideBalance)}
                </span>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">-</span>
            )
          }
          captionRight={
            isLoading ? (
              <Skeleton width={60} height="0.875em" />
            ) : view.fiatText !== null ? (
              <span className="text-xs tabular-nums text-muted-foreground">
                {view.fiatText}
                {view.changeText !== null && (
                  <span
                    className={`ml-1.5 ${view.changeDirection === 'positive' ? 'text-success' : 'text-destructive'}`}
                  >
                    {view.changeText}
                  </span>
                )}
              </span>
            ) : isError ? (
              <span className="text-xs text-muted-foreground">Couldn&apos;t load</span>
            ) : null
          }
        />
      </div>
    </Link>
  );
}
