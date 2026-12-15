import { Badge, Button, Col, Value } from '@stackr/wallet-ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { YStack } from 'tamagui';

interface BackupInterstitialProps {
  onBackupNow: () => void;
  onLater: () => void;
}

/**
 * One-time full-screen notice shown right after the silent seed generation on
 * first onboarding (shown-once semantics live in `useBackupStatus`; this is
 * purely presentational). Returning users never see it.
 */
export function BackupInterstitial({ onBackupNow, onLater }: BackupInterstitialProps) {
  const insets = useSafeAreaInsets();

  return (
    <YStack
      position="absolute"
      top={0}
      bottom={0}
      left={0}
      right={0}
      backgroundColor="$background"
      justifyContent="center"
      padding="$6"
      paddingTop={insets.top + 24}
      paddingBottom={insets.bottom + 24}
      gap="$4"
      zIndex={100}
    >
      <Badge tone="success">Wallet ready</Badge>
      <Value emphasis>Your wallet is ready</Value>
      <Col gap="$3">
        <Value fontSize="$3">
          One thing to know: the keys for Bitcoin, Stacks and Sui live only on this device until you
          back them up. If this phone is lost, they cannot be recovered.
        </Value>
        <Value tone="muted" fontSize="$3">
          Ethereum and Solana are different — those recover through your email sign-in.
        </Value>
      </Col>
      <Col gap="$2">
        <Button testID="interstitial-backup-now" variant="primary" onPress={onBackupNow}>
          Back up now
        </Button>
        <Button testID="interstitial-later" variant="ghost" onPress={onLater}>
          Later
        </Button>
      </Col>
    </YStack>
  );
}
