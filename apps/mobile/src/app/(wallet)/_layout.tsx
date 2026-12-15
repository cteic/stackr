import { BackupInterstitial } from '@/components/backup-interstitial';
import { useBackupStatus } from '@/lib/use-backup-status';
import { terminalDark } from '@stackr/wallet-ui';
import { Tabs, useRouter } from 'expo-router';
import { Text } from 'tamagui';

function TabLabel({ label, focused }: { label: string; focused: boolean }) {
  return (
    <Text
      fontFamily="$mono"
      fontSize="$2"
      textTransform="uppercase"
      letterSpacing={1}
      color={focused ? '$primary' : '$mutedForeground'}
    >
      {label}
    </Text>
  );
}

export default function WalletLayout() {
  const router = useRouter();
  const backup = useBackupStatus(false);

  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            backgroundColor: terminalDark.background,
            borderTopColor: terminalDark.border,
          },
          tabBarActiveTintColor: terminalDark.primary,
          tabBarInactiveTintColor: terminalDark.mutedForeground,
        }}
      >
        <Tabs.Screen
          name="balance"
          options={{
            title: 'Balance',
            tabBarIcon: () => null,
            tabBarLabel: ({ focused }) => <TabLabel label="Balance" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="activity"
          options={{
            title: 'Activity',
            tabBarIcon: () => null,
            tabBarLabel: ({ focused }) => <TabLabel label="Activity" focused={focused} />,
          }}
        />
        <Tabs.Screen
          name="backup"
          options={{
            title: 'Backup',
            tabBarIcon: () => null,
            tabBarLabel: ({ focused }) => <TabLabel label="Backup" focused={focused} />,
          }}
        />
      </Tabs>
      {backup.interstitialVisible ? (
        <BackupInterstitial
          onBackupNow={() => {
            void backup.dismissInterstitial();
            router.push('/(wallet)/backup');
          }}
          onLater={() => {
            void backup.dismissInterstitial();
          }}
        />
      ) : null}
    </>
  );
}
