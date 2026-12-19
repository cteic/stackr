import { BackupBanner } from '@/components/backup-banner';
import { useCurrency } from '@/lib/currency-store';
import { useLinkSession } from '@/lib/link-singleton';
import { bootstrapLocalWallet } from '@/lib/local-wallet-singleton';
import { usePrivacySettings } from '@/lib/privacy-store';
import { useAccountBalances, usePrices } from '@/lib/queries';
import { useSignQueue } from '@/lib/sign-queue-singleton';
import { useBackupStatus } from '@/lib/use-backup-status';
import { useWalletState } from '@/lib/use-wallet-state';
import { derivePortfolioTotal } from '@/lib/wallet-ui-adapters';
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
  const { queue } = useSignQueue();
  const { link } = useLinkSession();
  const { hideBalances, toggleHideBalances } = usePrivacySettings();
  const { currency, cycleCurrency } = useCurrency();

  const balances = useAccountBalances(accountsView.accounts);
  const chains = useMemo(
    () => [...new Set(accountsView.accounts.map((account) => account.wallet.chain))],
    [accountsView.accounts]
  );
  const prices = usePrices(chains, currency);

  const accountRows = useMemo(() => {
    return accountsView.accounts.map((account) => {
      const balance = balances.data?.find(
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
        address: account.wallet.address,
        balanceText: balance?.balance ?? '-',
        fiatText: view.fiatText ?? undefined,
        changeText: view.changeText ?? undefined,
        changeDirection: view.changeDirection ?? undefined,
      };
    });
  }, [accountsView.accounts, balances.data, prices.data, currency, hideBalances]);

  const portfolio = useMemo(
    () =>
      derivePortfolioTotal({
        accountCount: accountsView.accounts.length,
        balances: balances.data,
        prices: prices.data,
        currency,
        balancesPending: balances.isPending,
        pricesPending: prices.isPending,
        hasError: balances.isError || prices.isError,
      }),
    [
      accountsView.accounts.length,
      balances.data,
      balances.isPending,
      balances.isError,
      prices.data,
      prices.isPending,
      prices.isError,
      currency,
    ]
  );

  const backup = useBackupStatus(portfolio.totalFiat > 0);
  const { refresh: refreshBackup } = backup;
  // Re-read the persisted flags when the tab regains focus (e.g. returning
  // from a just-verified backup ceremony).
  useFocusEffect(
    useCallback(() => {
      void refreshBackup();
    }, [refreshBackup])
  );

  const copyAddress = useCallback(async (address: string) => {
    await Clipboard.setStringAsync(address);
  }, []);

  const refreshAll = useCallback(() => {
    void balances.refetch();
    void prices.refetch();
  }, [balances, prices]);

  const pendingNames = accountsView.pending.map((entry) => chainMeta[entry.chain].name);

  return (
    <ScrollView
      flex={1}
      backgroundColor="background"
      refreshControl={
        <RefreshControl
          refreshing={balances.isRefetching || prices.isRefetching}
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
          <Label>Total balance</Label>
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
          {accountRows.map((row) => (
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
                row.chain === 'btc' || row.chain === 'stx'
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

        {localWallet.status === 'error' ? (
          <Card borderColor="destructive" gap="2">
            <Badge tone="danger">Local keys unavailable</Badge>
            <Value tone="muted" fontSize="2">
              Could not derive Bitcoin, Stacks and Sui keys from device storage.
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
