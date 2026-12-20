import { BackupBanner } from '@/components/backup-banner';
import type { WalletAccount } from '@/lib/accounts';
import { useCurrency } from '@/lib/currency-singleton';
import { useLinkSession } from '@/lib/link-singleton';
import { bootstrapLocalWallet } from '@/lib/local-wallet-singleton';
import { usePrivacySettings } from '@/lib/privacy-store';
import { useAccountBalances, usePrices } from '@/lib/queries';
import { canSendFromRow } from '@/lib/send-flow';
import { useSignQueue } from '@/lib/sign-queue-singleton';
import { useBackupStatus } from '@/lib/use-backup-status';
import { useWalletState } from '@/lib/use-wallet-state';
import { derivePortfolioTotal, hasOwnedFunds } from '@/lib/wallet-ui-adapters';
import { useWatchedWallets } from '@/lib/watch-singleton';
import { excludeOwnedAddresses } from '@/lib/watch-store';
import { createPortfolioRowView } from '@stackr/features';
import { chainMeta } from '@stackr/models';
import {
  Badge,
  BalanceCard,
  Button,
  Card,
  Col,
  HIDDEN_VALUE,
  Label,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import * as Clipboard from 'expo-clipboard';
import { Link, router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from 'tamagui';

export default function BalanceScreen() {
  const insets = useSafeAreaInsets();
  const { accountsView, localWallet, logout } = useWalletState();
  const { watchedWallets } = useWatchedWallets();
  const { queue } = useSignQueue();
  const { link } = useLinkSession();
  const { hideBalances, toggleHideBalances } = usePrivacySettings();
  const { currency, cycleCurrency } = useCurrency();

  // A watched address the wallet already owns would be counted twice.
  const watchedAccounts: WalletAccount[] = useMemo(
    () =>
      excludeOwnedAddresses(
        watchedWallets,
        accountsView.accounts.map((account) => account.wallet)
      ).map((wallet) => ({ wallet, source: 'local' as const })),
    [watchedWallets, accountsView.accounts]
  );

  const allAccounts = useMemo(
    () => [...accountsView.accounts, ...watchedAccounts],
    [accountsView.accounts, watchedAccounts]
  );

  // Owned and watched balances load separately, so a slow or failing watched
  // address cannot hold back the owned accounts or the backup banner.
  const ownedBalances = useAccountBalances(accountsView.accounts);
  const watchedBalances = useAccountBalances(watchedAccounts);
  const balancesData = useMemo(
    () =>
      ownedBalances.data === undefined && watchedBalances.data === undefined
        ? undefined
        : [...(ownedBalances.data ?? []), ...(watchedBalances.data ?? [])],
    [ownedBalances.data, watchedBalances.data]
  );
  const balancesPending =
    (accountsView.accounts.length > 0 && ownedBalances.isPending) ||
    (watchedAccounts.length > 0 && watchedBalances.isPending);
  const balancesError = ownedBalances.isError || watchedBalances.isError;
  const chains = useMemo(
    () => [...new Set(allAccounts.map((account) => account.wallet.chain))],
    [allAccounts]
  );
  const prices = usePrices(chains, currency);

  const buildRows = useCallback(
    (sourceAccounts: WalletAccount[]) =>
      sourceAccounts.map((account) => {
        const balance = balancesData?.find(
          (entry) => entry.account.wallet.id === account.wallet.id
        )?.balance;
        const price = prices.data?.find((entry) => entry.chain === account.wallet.chain);
        const view = createPortfolioRowView({
          wallet: account.wallet,
          balance,
          price,
          settings: { currency, hideBalance: hideBalances },
        });
        return {
          id: account.wallet.id,
          chain: account.wallet.chain,
          label: account.wallet.label,
          address: account.wallet.address,
          balanceText: balance?.balance ?? '-',
          fiatText: view.fiatText ?? undefined,
          changeText: view.changeText ?? undefined,
          changeDirection: view.changeDirection ?? undefined,
        };
      }),
    [balancesData, prices.data, currency, hideBalances]
  );

  const selfCustodyRows = useMemo(
    () => buildRows(accountsView.accounts),
    [buildRows, accountsView.accounts]
  );
  const watchedRows = useMemo(() => buildRows(watchedAccounts), [buildRows, watchedAccounts]);

  const portfolio = useMemo(
    () =>
      derivePortfolioTotal({
        accountCount: allAccounts.length,
        balances: balancesData,
        prices: prices.data,
        currency,
        balancesPending,
        pricesPending: prices.isPending,
        hasError: balancesError || prices.isError,
      }),
    [
      allAccounts.length,
      balancesData,
      balancesPending,
      balancesError,
      prices.data,
      prices.isPending,
      prices.isError,
      currency,
    ]
  );

  // Urgent backup banner tracks only funds held by keys on this device (not watch-only cold vaults).
  const backup = useBackupStatus(hasOwnedFunds(ownedBalances.data));
  const { refresh: refreshBackup } = backup;
  useFocusEffect(
    useCallback(() => {
      void refreshBackup();
    }, [refreshBackup])
  );

  const copyAddress = useCallback(async (address: string) => {
    await Clipboard.setStringAsync(address);
  }, []);

  const refreshAll = useCallback(() => {
    void ownedBalances.refetch();
    void watchedBalances.refetch();
    void prices.refetch();
  }, [ownedBalances, watchedBalances, prices]);

  const pendingNames = accountsView.pending.map((entry) => chainMeta[entry.chain].name);

  return (
    <ScrollView
      flex={1}
      backgroundColor="background"
      refreshControl={
        <RefreshControl
          refreshing={
            ownedBalances.isRefetching || watchedBalances.isRefetching || prices.isRefetching
          }
          onRefresh={refreshAll}
          tintColor={terminalDark.primary}
        />
      }
    >
      <Col padding="4" paddingTop={insets.top + 16} paddingBottom={insets.bottom + 24} gap="4">
        <Row justifyContent="space-between" gap="2" flexWrap="wrap">
          <Col gap="1">
            <Value fontWeight="600">Stackr Wallet</Value>
            {link.status === 'paired' ? <Badge tone="success">Linked to web</Badge> : null}
          </Col>
          <Row gap="2" flexWrap="wrap">
            {queue.length === 0 ? null : (
              <Link href="/sign" asChild>
                <Button variant="primary" size="sm">
                  {`${queue.length} to sign`}
                </Button>
              </Link>
            )}
            <Button variant="secondary" size="sm" onPress={cycleCurrency}>
              {currency.toUpperCase()}
            </Button>
            <Button variant="secondary" size="sm" onPress={toggleHideBalances}>
              {hideBalances ? 'Show' : 'Hide'}
            </Button>
            <Link href="/watch" asChild>
              <Button variant="secondary" size="sm">
                + Watch
              </Button>
            </Link>
            <Link href="/link" asChild>
              <Button variant="ghost" size="sm">
                Link web
              </Button>
            </Link>
            <Link href="/settings" asChild>
              <Button variant="ghost" size="sm">
                Settings
              </Button>
            </Link>
            {logout === null ? null : (
              <Button variant="ghost" size="sm" onPress={() => void logout()}>
                Out
              </Button>
            )}
          </Row>
        </Row>

        <BackupBanner variant={backup.banner} onDismiss={backup.dismissBanner} />

        <Col gap="1">
          <Label>{watchedRows.length > 0 ? 'Total portfolio balance' : 'Total balance'}</Label>
          <Value fontSize="9" fontWeight="600">
            {hideBalances ? HIDDEN_VALUE : portfolio.displayText}
          </Value>
        </Col>

        {portfolio.isIncomplete ? (
          <Card borderColor="warning" gap="2">
            <Badge tone="warning">Partial data</Badge>
            <Value tone="muted" fontSize="2">
              Some balances or live prices could not be loaded. Pull down or retry to refresh.
            </Value>
            <Button variant="secondary" size="sm" onPress={refreshAll}>
              Retry refresh
            </Button>
          </Card>
        ) : null}

        <Col gap="3">
          <Label>Self-custody accounts</Label>
          {selfCustodyRows.map((row) => (
            <BalanceCard
              key={row.id}
              chain={row.chain}
              balance={row.balanceText}
              fiatValue={row.fiatText}
              changeText={row.changeText}
              changeDirection={row.changeDirection}
              address={row.address}
              onCopyAddress={copyAddress}
              onSend={
                canSendFromRow(row, localWallet.addresses)
                  ? () =>
                      router.push({
                        pathname: '/send',
                        params: { chain: row.chain },
                      })
                  : undefined
              }
              onReceive={() =>
                router.push({
                  pathname: '/receive',
                  params: { chain: row.chain },
                })
              }
              hidden={hideBalances}
            />
          ))}
        </Col>

        {watchedRows.length > 0 ? (
          <Col gap="3">
            <Row justifyContent="space-between">
              <Label>Watched portfolio</Label>
              <Link href="/watch" asChild>
                <Button variant="ghost" size="sm">
                  Manage
                </Button>
              </Link>
            </Row>
            {watchedRows.map((row) => (
              <Col key={row.id} gap="1">
                <Row justifyContent="space-between">
                  <Label>{row.label}</Label>
                  <Badge tone="neutral">Watch-only</Badge>
                </Row>
                <BalanceCard
                  chain={row.chain}
                  balance={row.balanceText}
                  fiatValue={row.fiatText}
                  changeText={row.changeText}
                  changeDirection={row.changeDirection}
                  address={row.address}
                  onCopyAddress={copyAddress}
                  onReceive={() =>
                    router.push({
                      pathname: '/receive',
                      params: { chain: row.chain, watched: row.id },
                    })
                  }
                  hidden={hideBalances}
                />
              </Col>
            ))}
          </Col>
        ) : null}

        {localWallet.status === 'error' ? (
          <Card borderColor="destructive" gap="2">
            <Badge tone="danger">Local keys unavailable</Badge>
            <Value tone="muted" fontSize="2">
              Could not read the keys from device storage.
            </Value>
            <Button variant="secondary" size="sm" onPress={() => void bootstrapLocalWallet()}>
              Retry key setup
            </Button>
          </Card>
        ) : pendingNames.length === 0 ? null : (
          <Card borderStyle="dashed" gap="1">
            <Label>{pendingNames.join(' · ')}</Label>
            <Value tone="muted" fontSize="2">
              Setting up local keys on this device…
            </Value>
          </Card>
        )}
      </Col>
    </ScrollView>
  );
}
