import { isLinkAvailable, useLinkSession } from '@/lib/link-singleton';
import { useWalletState } from '@/lib/use-wallet-state';
import { AnnouncedAddressSchema, type AnnouncedAddress } from '@stackr/wallet-link';
import { Badge, Button, Card, Col, Value } from '@stackr/wallet-ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { YStack } from 'tamagui';

/**
 * "Connect to Stackr web" — scan the QR shown in the stackr.ie connect modal,
 * pair over the encrypted link, and announce this wallet's addresses. While
 * paired, sign requests from the portfolio arrive on the sign sheet.
 */
export default function LinkScreen() {
  const insets = useSafeAreaInsets();
  const { link, pair, disconnect } = useLinkSession();
  const { accountsView } = useWalletState();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);

  const addresses: AnnouncedAddress[] = accountsView.accounts.map((account) =>
    AnnouncedAddressSchema.parse({
      chain: account.wallet.chain,
      address: account.wallet.address,
      label: account.wallet.label,
    })
  );

  async function beginScan(): Promise<void> {
    if (permission === null || !permission.granted) {
      const asked = await requestPermission();
      if (!asked.granted) return;
    }
    setScanning(true);
  }

  function onScanned(data: string): void {
    if (link.status === 'pairing') return;
    setScanning(false);
    void pair(data, addresses);
  }

  return (
    <YStack
      flex={1}
      backgroundColor="$background"
      padding="$4"
      paddingTop={insets.top + 16}
      paddingBottom={insets.bottom + 16}
      gap="$4"
    >
      <Value emphasis>Connect to Stackr web</Value>

      {!isLinkAvailable() ? (
        <Card title="Pairing unavailable">
          <Badge tone="neutral">Not configured</Badge>
          <Value tone="muted" fontSize="$3">
            Pairing is not configured in this build.
          </Value>
        </Card>
      ) : link.status === 'paired' ? (
        <Card title="Active session">
          <Badge tone="success">Paired</Badge>
          <Value fontSize="$3">
            Paired with stackr.ie. Your addresses are shared and sign requests from the portfolio
            will appear here for approval.
          </Value>
          <Button variant="danger" onPress={() => void disconnect()}>
            Disconnect
          </Button>
        </Card>
      ) : scanning ? (
        <Col flex={1} gap="$3">
          <CameraView
            style={{ flex: 1 }}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={(result) => onScanned(result.data)}
          />
          <Button variant="ghost" onPress={() => setScanning(false)}>
            Cancel
          </Button>
        </Col>
      ) : (
        <Card title="End-to-end encrypted link">
          <Value tone="muted" fontSize="$3">
            On stackr.ie, open Connect wallet and choose Stackr Wallet, then scan the QR code it
            shows. The connection is end-to-end encrypted — the relay never sees your addresses.
          </Value>
          {link.status === 'pairing' ? (
            <Badge tone="info">Pairing…</Badge>
          ) : (
            <Button variant="primary" onPress={() => void beginScan()}>
              Scan pairing code
            </Button>
          )}
          {link.status === 'error' ? (
            <Value tone="negative" fontSize="$2">
              {link.message}
            </Value>
          ) : null}
        </Card>
      )}

      <Button variant="ghost" onPress={() => router.back()}>
        Back
      </Button>
    </YStack>
  );
}
