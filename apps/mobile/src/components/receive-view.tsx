import type { ReceiveRequest } from '@/lib/receive-request';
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
import type { ComponentType } from 'react';
import type { ColorValue } from 'react-native';
// @ts-expect-error react-native-qrcode-styled@0.3.3 omits the "types" field from package.json
import RawQRCodeStyled from 'react-native-qrcode-styled';
import { ScrollView, View } from 'tamagui';

interface QRCodeStyledProps {
  data: string;
  pieceSize?: number;
  padding?: number;
  color?: ColorValue;
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
}

const QRCodeStyled: ComponentType<QRCodeStyledProps> = RawQRCodeStyled;

export interface ReceiveViewProps {
  request: ReceiveRequest;
  topInset: number;
  bottomInset: number;
  onCopyAddress: (value: string) => Promise<void>;
  onShareAddress: () => void;
  /** Opens the card checkout for this address. Absent on a chain with nothing to buy. */
  onBuy?: () => void;
  onBack: () => void;
}

export function ReceiveView({
  request,
  topInset,
  bottomInset,
  onCopyAddress,
  onShareAddress,
  onBuy,
  onBack,
}: ReceiveViewProps) {
  if (!request.ok) {
    return (
      <ScrollView flex={1} backgroundColor="background">
        <Col padding="4" paddingTop={topInset + 16} paddingBottom={bottomInset + 24} gap="4">
          <Value emphasis>Receive</Value>
          <Card title="Invalid receive request" borderColor="destructive">
            <Badge tone="danger">Cannot display QR</Badge>
            <Value tone="muted" fontSize="3">
              {request.error}
            </Value>
          </Card>
          <Button variant="ghost" onPress={onBack}>
            Back
          </Button>
        </Col>
      </ScrollView>
    );
  }

  const { chain, address } = request;
  const meta = chainMeta[chain];

  return (
    <ScrollView flex={1} backgroundColor="background">
      <Col padding="4" paddingTop={topInset + 16} paddingBottom={bottomInset + 24} gap="4">
        <Row justifyContent="space-between" gap="2">
          <Value emphasis>Receive</Value>
          <ChainBadge chain={chain} />
        </Row>

        <Card borderColor="warning" gap="2">
          <Badge tone="warning">Network check</Badge>
          <Value fontSize="3">{`Only send ${meta.name} (${meta.symbol}) to this address.`}</Value>
        </Card>

        <Card alignItems="center" gap="4">
          <View backgroundColor="#ffffff" padding={16}>
            <QRCodeStyled data={address} pieceSize={6} color="#000000" />
          </View>

          <Col width="100%" gap="1">
            <Label>{`${meta.name} address`}</Label>
            <Value userSelect="text" fontSize="2">
              {address}
            </Value>
          </Col>

          <Row width="100%" justifyContent="space-between" gap="2" flexWrap="wrap">
            <CopyButton
              value={address}
              label="Copy"
              context={`${meta.name} address`}
              copy={onCopyAddress}
            />
            <Button variant="primary" size="sm" onPress={onShareAddress}>
              Share address
            </Button>
          </Row>
        </Card>

        {onBuy && (
          <Card gap="2">
            <Button variant="primary" onPress={onBuy}>
              Buy with card
            </Button>
            <Value tone="muted" fontSize="2">
              Opens stackr.ie and sends it this address. The checkout is run by Swapped.
            </Value>
          </Card>
        )}

        <Button variant="ghost" onPress={onBack}>
          Back
        </Button>
      </Col>
    </ScrollView>
  );
}
