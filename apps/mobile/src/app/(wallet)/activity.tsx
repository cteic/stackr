import type { WalletAccount } from '@/lib/accounts';
import { usePrivacySettings } from '@/lib/privacy-store';
import { useActivity } from '@/lib/queries';
import { useWalletState } from '@/lib/use-wallet-state';
import { toActivityItems } from '@/lib/wallet-ui-adapters';
import { useWatchedWallets } from '@/lib/watch-singleton';
import {
  ActivityList,
  Badge,
  Button,
  Card,
  Col,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import { useMemo } from 'react';
import { RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from 'tamagui';

export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const { accountsView } = useWalletState();
  const { watchedWallets } = useWatchedWallets();
  const { hideBalances, toggleHideBalances } = usePrivacySettings();
  const allAccounts: WalletAccount[] = useMemo(
    () => [
      ...accountsView.accounts,
      ...watchedWallets.map((wallet) => ({ wallet, source: 'local' as const })),
    ],
    [accountsView.accounts, watchedWallets]
  );
  const activity = useActivity(allAccounts);

  const items = useMemo(() => toActivityItems(activity.data ?? []), [activity.data]);
  const now = useMemo(
    () => new Date(activity.dataUpdatedAt > 0 ? activity.dataUpdatedAt : Date.now()),
    [activity.dataUpdatedAt]
  );

  return (
    <ScrollView
      flex={1}
      backgroundColor="background"
      refreshControl={
        <RefreshControl
          refreshing={activity.isRefetching}
          onRefresh={() => void activity.refetch()}
          tintColor={terminalDark.primary}
        />
      }
    >
      <Col padding="4" paddingTop={insets.top + 16} paddingBottom={insets.bottom + 24} gap="4">
        <Row justifyContent="space-between">
          <Value fontWeight="600">Activity</Value>
          <Button variant="secondary" size="sm" onPress={toggleHideBalances}>
            {hideBalances ? 'Show' : 'Hide'}
          </Button>
        </Row>

        {activity.isError ? (
          <Card borderColor="warning" gap="2">
            <Badge tone="warning">Feed unavailable</Badge>
            <Value tone="muted" fontSize="2">
              Could not fetch recent transactions. Pull down or retry.
            </Value>
            <Button variant="secondary" size="sm" onPress={() => void activity.refetch()}>
              Retry
            </Button>
          </Card>
        ) : null}

        <ActivityList
          items={items}
          now={now}
          hidden={hideBalances}
          emptyMessage={
            activity.isPending
              ? 'Loading activity…'
              : 'No activity yet. Transactions across your chains land here.'
          }
        />
      </Col>
    </ScrollView>
  );
}
