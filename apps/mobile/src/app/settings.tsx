import { useCurrency } from '@/lib/currency-singleton';
import { SUPPORTED_CURRENCIES } from '@/lib/currency-store';
import { wipeLocalWallet } from '@/lib/local-wallet-singleton';
import { usePrivacySettings } from '@/lib/privacy-store';
import {
  ActionButton,
  ActionButtonText,
  Badge,
  Button,
  Card,
  Col,
  createHoldToConfirm,
  Label,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import { Link, router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from 'tamagui';

const LEGAL_LINKS = [
  { label: 'Privacy policy', url: 'https://stackr.ie/privacy' },
  { label: 'Terms of service', url: 'https://stackr.ie/terms' },
  { label: 'Support & FAQ', url: 'https://stackr.ie/support' },
] as const;

function HoldToWipe({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const [progress, setProgress] = useState(0);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const hold = useMemo(
    () =>
      createHoldToConfirm({
        holdMs: 1200,
        onConfirm: () => onConfirmRef.current(),
        onProgress: setProgress,
      }),
    []
  );

  useEffect(() => hold.dispose, [hold]);

  return (
    <Col gap="2">
      <ActionButton
        tone="danger"
        disabled={busy}
        onPressIn={busy ? undefined : hold.start}
        onPressOut={busy ? undefined : hold.cancel}
      >
        <ActionButtonText tone="danger">
          {busy
            ? 'Wiping wallet…'
            : progress > 0 && progress < 1
              ? 'Keep holding to wipe…'
              : 'Hold to wipe local wallet'}
        </ActionButtonText>
      </ActionButton>
      <View style={{ height: 2, backgroundColor: terminalDark.muted }}>
        <View
          style={{
            height: 2,
            width: `${Math.round(progress * 100)}%`,
            backgroundColor: terminalDark.destructive,
          }}
        />
      </View>
    </Col>
  );
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { currency, setCurrency } = useCurrency();
  const { hideBalances, toggleHideBalances } = usePrivacySettings();
  const [wiping, setWiping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleWipe(): Promise<void> {
    if (wiping) return;
    setWiping(true);
    setError(null);
    try {
      await wipeLocalWallet();
      router.replace('/');
    } catch {
      setError('Could not wipe local wallet keys from secure storage.');
    } finally {
      setWiping(false);
    }
  }

  return (
    <ScrollView flex={1} backgroundColor="background">
      <Col padding="4" paddingTop={insets.top + 16} paddingBottom={insets.bottom + 24} gap="4">
        <Row justifyContent="space-between" gap="2">
          <Value emphasis>Settings</Value>
          <Button variant="ghost" size="sm" onPress={() => router.back()}>
            Back
          </Button>
        </Row>

        <Card title="Display currency">
          <Row gap="2" flexWrap="wrap">
            {SUPPORTED_CURRENCIES.map((code) => (
              <Button
                key={code}
                size="sm"
                variant={currency === code ? 'primary' : 'secondary'}
                onPress={() => setCurrency(code)}
              >
                {code.toUpperCase()}
              </Button>
            ))}
          </Row>
        </Card>

        <Card title="Privacy & security">
          <Row justifyContent="space-between" gap="2">
            <Col flexShrink={1} gap="1">
              <Label>Hide balances</Label>
              <Value tone="muted" fontSize="2">
                Mask amounts on Balance and Activity screens.
              </Value>
            </Col>
            <Button variant="secondary" size="sm" onPress={toggleHideBalances}>
              {hideBalances ? 'Hidden' : 'Visible'}
            </Button>
          </Row>
          <Row gap="2" flexWrap="wrap">
            <Link href="/(wallet)/backup" asChild>
              <Button variant="secondary" size="sm">
                Backup phrase
              </Button>
            </Link>
            <Link href="/restore" asChild>
              <Button variant="secondary" size="sm">
                Restore phrase
              </Button>
            </Link>
          </Row>
        </Card>

        <Card title="About & legal">
          <Badge tone="neutral">Non-custodial · keys stay on device</Badge>
          <Col gap="2">
            {LEGAL_LINKS.map((item) => (
              <Button
                key={item.url}
                variant="ghost"
                size="sm"
                justifyContent="flex-start"
                onPress={() => void Linking.openURL(item.url)}
              >
                {item.label}
              </Button>
            ))}
          </Col>
        </Card>

        <Card title="Danger zone" borderColor="destructive">
          <Badge tone="danger">Irreversible</Badge>
          <Value tone="muted" fontSize="2">
            Removes your local BIP-39 recovery phrase from this device. Make sure your phrase is
            backed up offline before wiping.
          </Value>
          {error === null ? null : (
            <Value tone="negative" fontSize="2">
              {error}
            </Value>
          )}
          <HoldToWipe busy={wiping} onConfirm={() => void handleWipe()} />
        </Card>
      </Col>
    </ScrollView>
  );
}
