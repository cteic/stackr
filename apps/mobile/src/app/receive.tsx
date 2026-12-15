import { resolveReceiveRequest } from '@/lib/receive-request';
import { useWalletState } from '@/lib/use-wallet-state';
import { useWatchedWallets } from '@/lib/watch-singleton';
import { chainMeta } from '@stackr/models';
import {
  Badge,
  Button,
  Card,
  ChainBadge,
  Col,
  CopyButton,
  Label,
  Row,
  Value,
} from '@stackr/wallet-ui';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, type ComponentType } from 'react';
import { Share, type ColorValue } from 'react-native';
// @ts-expect-error react-native-qrcode-styled@0.3.3 omits the "types" field from package.json
import RawQRCodeStyled from 'react-native-qrcode-styled';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, View } from 'tamagui';

interface QRCodeStyledProps {
  data: string;
  pieceSize?: number;
  padding?: number;
  color?: ColorValue;
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
}

const QRCodeStyled: ComponentType<QRCodeStyledProps> = RawQRCodeStyled;

export default function ReceiveScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ chain?: string; watched?: string }>();
  const { accountsView } = useWalletState();
  const { watchedWallets } = useWatchedWallets();
  const request = resolveReceiveRequest(params.chain, accountsView.accounts, {
    id: params.watched,
    wallets: watchedWallets,
  });
  const validChain = request.ok ? request.chain : null;
  const validAddress = request.ok ? request.address : null;

  const copyAddress = useCallback(async (value: string) => {
    await Clipboard.setStringAsync(value);
  }, []);

  const shareAddress = useCallback(async () => {
    if (validChain === null || validAddress === null) return;
    try {
      await Share.share({
        message: validAddress,
        title: `${chainMeta[validChain].name} receive address`,
      });
    } catch {
      // Dismissing or cancelling the OS share sheet is non-fatal.
    }
  }, [validAddress, validChain]);

  if (!request.ok) {
    return (
      <ScrollView
        flex={1}
        backgroundColor="$background"
        contentContainerStyle={{
          padding: 16,
          paddingTop: insets.top + 16,
          paddingBottom: insets.bottom + 24,
          gap: 16,
        }}
      >
        <Value emphasis>Receive</Value>
        <Card title="Invalid receive request" borderColor="$destructive">
          <Badge tone="danger">Cannot display QR</Badge>
          <Value tone="muted" fontSize="$3">
            {request.error}
          </Value>
        </Card>
        <Button variant="ghost" onPress={() => router.back()}>
          Back
        </Button>
      </ScrollView>
    );
  }

  const { chain, address } = request;
  const meta = chainMeta[chain];

  return (
    <ScrollView
      flex={1}
      backgroundColor="$background"
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 24,
        gap: 16,
      }}
    >
      <Row justifyContent="space-between" gap="$2">
        <Value emphasis>Receive</Value>
        <ChainBadge chain={chain} />
      </Row>

      <Card borderColor="$warning" gap="$2">
        <Badge tone="warning">Network check</Badge>
        <Value fontSize="$3">{`Only send ${meta.name} (${meta.symbol}) to this address.`}</Value>
      </Card>

      <Card alignItems="center" gap="$4">
        <View backgroundColor="#ffffff" padding={16}>
          <QRCodeStyled data={address} pieceSize={6} color="#000000" />
        </View>

        <Col width="100%" gap="$1">
          <Label>{`${meta.name} address`}</Label>
          <Value selectable fontSize="$2">
            {address}
          </Value>
        </Col>

        <Row width="100%" justifyContent="space-between" gap="$2" flexWrap="wrap">
          <CopyButton
            value={address}
            label="Copy"
            context={`${meta.name} address`}
            copy={copyAddress}
          />
          <Button variant="primary" size="sm" onPress={() => void shareAddress()}>
            Share address
          </Button>
        </Row>
      </Card>

      <Button variant="ghost" onPress={() => router.back()}>
        Back
      </Button>
    </ScrollView>
  );
}
