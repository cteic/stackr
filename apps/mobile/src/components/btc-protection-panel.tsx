import { validateAddress } from '@stackr/models';
import type { ClassifiedBtcUtxos, ProtectedBtcCoin } from '@stackr/services';
import { Badge, Button, Card, Col, Field, MonoValue, Row, Value } from '@stackr/wallet-ui';

interface ProtectedCoinCardProps {
  coin: ProtectedBtcCoin;
  busy: boolean;
  onStartMove: (coin: ProtectedBtcCoin) => void;
  onUnprotectAsset: (assetId: string) => void;
}

function ProtectedCoinCard({ coin, busy, onStartMove, onUnprotectAsset }: ProtectedCoinCardProps) {
  return (
    <Card gap="$2">
      <Row justifyContent="space-between" gap="$2">
        <MonoValue value={coin.outpoint} head={8} tail={6} />
        <Value fontSize="$2">{`${coin.utxo.valueSats.toString()} sats`}</Value>
      </Row>
      {coin.reasons.map((reason) => (
        <Value key={reason} tone="muted" fontSize="$2">
          {`Held back: ${reason}`}
        </Value>
      ))}
      {coin.canMoveSafely ? (
        <Row gap="$2" flexWrap="wrap">
          <Button size="sm" variant="secondary" disabled={busy} onPress={() => onStartMove(coin)}>
            Move coin safely
          </Button>
          {coin.remainingProtectedAssets.map((asset) => (
            <Button
              key={asset.id}
              size="sm"
              variant="ghost"
              disabled={busy}
              onPress={() => onUnprotectAsset(asset.id)}
            >
              {`Unprotect ${asset.label}`}
            </Button>
          ))}
        </Row>
      ) : null}
    </Card>
  );
}

interface MoveProtectedCoinFormProps {
  coin: ProtectedBtcCoin;
  recipient: string;
  busy: boolean;
  onChangeRecipient: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

function MoveProtectedCoinForm({
  coin,
  recipient,
  busy,
  onChangeRecipient,
  onSubmit,
  onCancel,
}: MoveProtectedCoinFormProps) {
  const recipientValid = validateAddress('btc', recipient.trim()).valid;
  return (
    <Card borderColor="$primary" title="Move protected coin" gap="$2">
      <Value tone="muted" fontSize="$2">
        Moves this exact coin ({coin.utxo.valueSats.toString()} sats) intact to another Bitcoin
        address you own. A separate verified coin pays the network fee.
      </Value>
      <Field
        label="Destination BTC address"
        value={recipient}
        onChangeText={onChangeRecipient}
        placeholder="bc1p…"
        autoCapitalize="none"
        autoCorrect={false}
        disabled={busy}
      />
      <Row gap="$2">
        <Button size="sm" variant="primary" disabled={busy || !recipientValid} onPress={onSubmit}>
          Sign & move coin
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onPress={onCancel}>
          Cancel
        </Button>
      </Row>
    </Card>
  );
}

interface ProtectionStatusBodyProps {
  loading: boolean;
  coins: ClassifiedBtcUtxos | null;
  busy: boolean;
  onStartMove: (coin: ProtectedBtcCoin) => void;
  onUnprotectAsset: (assetId: string) => void;
}

function ProtectionStatusBody({
  loading,
  coins,
  busy,
  onStartMove,
  onUnprotectAsset,
}: ProtectionStatusBodyProps) {
  if (loading) {
    return (
      <Value tone="muted" fontSize="$2">
        Checking coins for Ordinals and Runes…
      </Value>
    );
  }
  if (coins === null) return null;
  if (coins.verificationStatus !== 'verified') {
    return (
      <Col gap="$1">
        <Badge tone="warning">Sends paused: asset check unavailable</Badge>
        <Value tone="muted" fontSize="$2">
          {coins.verificationReason ??
            'Unable to verify Ordinals or Runes on your Bitcoin coins. Sends stay paused rather than spending unknown coins.'}
        </Value>
      </Col>
    );
  }
  if (coins.protected.length === 0) {
    const unprotectedCount = coins.spendable.length - coins.cardinal.length;
    const summaryText =
      unprotectedCount > 0
        ? `${coins.cardinal.length} clean coin(s) and ${unprotectedCount} explicitly unprotected asset coin(s) spendable.`
        : `All ${coins.cardinal.length} confirmed coin(s) verified clean of Ordinals and Runes.`;
    return (
      <Value tone="muted" fontSize="$2">
        {summaryText}
      </Value>
    );
  }
  return (
    <Col gap="$2">
      <Badge tone="info">{`${coins.protected.length} protected coin(s) held back`}</Badge>
      {coins.protected.map((coin) => (
        <ProtectedCoinCard
          key={coin.outpoint}
          coin={coin}
          busy={busy}
          onStartMove={onStartMove}
          onUnprotectAsset={onUnprotectAsset}
        />
      ))}
    </Col>
  );
}

export interface BtcProtectionPanelProps {
  loading: boolean;
  coins: ClassifiedBtcUtxos | null;
  movingCoin: ProtectedBtcCoin | null;
  moveRecipient: string;
  busy: boolean;
  onStartMove: (coin: ProtectedBtcCoin) => void;
  onUnprotectAsset: (assetId: string) => void;
  onChangeMoveRecipient: (value: string) => void;
  onSubmitMove: () => void;
  onCancelMove: () => void;
}

export function BtcProtectionPanel({
  loading,
  coins,
  movingCoin,
  moveRecipient,
  busy,
  onStartMove,
  onUnprotectAsset,
  onChangeMoveRecipient,
  onSubmitMove,
  onCancelMove,
}: BtcProtectionPanelProps) {
  return (
    <Card title="Ordinals & Runes protection" gap="$2">
      <ProtectionStatusBody
        loading={loading}
        coins={coins}
        busy={busy}
        onStartMove={onStartMove}
        onUnprotectAsset={onUnprotectAsset}
      />
      {movingCoin !== null ? (
        <MoveProtectedCoinForm
          coin={movingCoin}
          recipient={moveRecipient}
          busy={busy}
          onChangeRecipient={onChangeMoveRecipient}
          onSubmit={onSubmitMove}
          onCancel={onCancelMove}
        />
      ) : null}
    </Card>
  );
}
