import type { InspectedBtcCoins } from '@/lib/send-flow';
import type { UnprotectedAsset } from '@/lib/unprotected-assets-store';
import { validateAddress } from '@stackr/models';
import type { BtcCoinAsset, ProtectedBtcCoin } from '@stackr/services';
import { Badge, Button, Card, Col, Field, MonoValue, Row, Value } from '@stackr/wallet-ui';

const HELD_BACK_PREFIX = 'Held back: ';

function heldBackText(reason: string): string {
  return reason.startsWith(HELD_BACK_PREFIX) ? reason : `${HELD_BACK_PREFIX}${reason}`;
}

interface ProtectedCoinCardProps {
  coin: ProtectedBtcCoin;
  busy: boolean;
  onStartMove: (coin: ProtectedBtcCoin) => void;
  onRequestUnprotect: (asset: BtcCoinAsset) => void;
}

export function ProtectedCoinCard({
  coin,
  busy,
  onStartMove,
  onRequestUnprotect,
}: ProtectedCoinCardProps) {
  return (
    <Card gap="2">
      <Row justifyContent="space-between" gap="2">
        <MonoValue value={coin.outpoint} head={8} tail={6} />
        <Value fontSize="2">{`${coin.utxo.valueSats.toString()} sats`}</Value>
      </Row>
      {coin.reasons.map((reason) => (
        <Value key={reason} tone="muted" fontSize="2">
          {heldBackText(reason)}
        </Value>
      ))}
      {coin.canMoveSafely ? (
        <Row gap="2" flexWrap="wrap">
          <Button size="sm" variant="secondary" disabled={busy} onPress={() => onStartMove(coin)}>
            Move coin safely
          </Button>
          {coin.remainingProtectedAssets.map((asset) => (
            <Button
              key={asset.id}
              size="sm"
              variant="ghost"
              disabled={busy}
              onPress={() => onRequestUnprotect(asset)}
            >
              {`Unprotect ${asset.label}`}
            </Button>
          ))}
        </Row>
      ) : null}
    </Card>
  );
}

export interface UnprotectConfirmProps {
  asset: UnprotectedAsset;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Unprotecting lets a plain send spend the asset, so it needs a second, named confirmation. */
export function UnprotectConfirm({ asset, busy, onConfirm, onCancel }: UnprotectConfirmProps) {
  return (
    <Card title={`Unprotect ${asset.label}?`} borderColor="destructive" gap="2">
      <Value fontSize="2">
        {`A normal Bitcoin send will then be able to spend the coin holding ${asset.label}, and ${asset.label} goes with it. You can protect it again below.`}
      </Value>
      <Row gap="2" flexWrap="wrap">
        <Button size="sm" variant="danger" disabled={busy} onPress={onConfirm}>
          {`Unprotect ${asset.label}`}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onPress={onCancel}>
          Keep protected
        </Button>
      </Row>
    </Card>
  );
}

export interface UnprotectedAssetListProps {
  assets: readonly UnprotectedAsset[];
  busy: boolean;
  onReprotect: (assetId: string) => void;
}

export function UnprotectedAssetList({ assets, busy, onReprotect }: UnprotectedAssetListProps) {
  if (assets.length === 0) return null;
  return (
    <Col gap="2">
      <Badge tone="warning">{`${assets.length} unprotected`}</Badge>
      {assets.map((asset) => (
        <Row key={asset.id} justifyContent="space-between" gap="2">
          <Value fontSize="2" flexShrink={1}>
            {asset.label}
          </Value>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onPress={() => onReprotect(asset.id)}
          >
            Protect again
          </Button>
        </Row>
      ))}
    </Col>
  );
}

interface MoveProtectedCoinFormProps {
  coin: ProtectedBtcCoin;
  recipient: string;
  busy: boolean;
  /** Set while the move's fee is loading or its review is shown. */
  locked: boolean;
  loading: boolean;
  onChangeRecipient: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

function MoveProtectedCoinForm({
  coin,
  recipient,
  busy,
  locked,
  loading,
  onChangeRecipient,
  onSubmit,
  onCancel,
}: MoveProtectedCoinFormProps) {
  const recipientValid = validateAddress('btc', recipient.trim()).valid;
  return (
    <Card borderColor="primary" title="Move protected coin" gap="2">
      <Value tone="muted" fontSize="2">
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
        disabled={busy || locked}
      />
      <Row gap="2">
        <Button
          testID="move-review"
          size="sm"
          variant="primary"
          disabled={busy || locked || !recipientValid}
          onPress={onSubmit}
        >
          {loading ? 'Getting fee…' : 'Review move'}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onPress={onCancel}>
          Cancel
        </Button>
      </Row>
    </Card>
  );
}

export interface ProtectionStatusBodyProps {
  loading: boolean;
  coins: InspectedBtcCoins | null;
  busy: boolean;
  onStartMove: (coin: ProtectedBtcCoin) => void;
  onRequestUnprotect: (asset: BtcCoinAsset) => void;
}

export function ProtectionStatusBody({
  loading,
  coins,
  busy,
  onStartMove,
  onRequestUnprotect,
}: ProtectionStatusBodyProps) {
  if (loading) {
    return (
      <Value tone="muted" fontSize="2">
        Checking coins for Ordinals and Runes…
      </Value>
    );
  }
  if (coins === null) return null;
  if (coins.protectionMode === 'unavailable') {
    return (
      <Col gap="1">
        <Badge tone="danger">Sends paused: asset check failed</Badge>
        <Value tone="muted" fontSize="2">
          The Ordinals and Runes check did not answer, so Bitcoin sends are paused rather than risk
          spending an asset. Try again later.
        </Value>
        {coins.verificationReason === null ? null : (
          <Value tone="muted" fontSize="2">
            {coins.verificationReason}
          </Value>
        )}
      </Col>
    );
  }
  const heuristic = coins.protectionMode === 'heuristic';
  const header = heuristic ? (
    <Col gap="1">
      <Badge tone="warning">Size rule protection</Badge>
      <Value tone="muted" fontSize="2">
        {coins.verificationReason ?? ''}
      </Value>
    </Col>
  ) : null;

  if (coins.protected.length === 0) {
    const unprotectedCount = coins.spendable.length - coins.cardinal.length;
    const summaryText =
      unprotectedCount > 0
        ? `${coins.cardinal.length} clean coin(s) and ${unprotectedCount} explicitly unprotected asset coin(s) spendable.`
        : `All ${coins.cardinal.length} confirmed coin(s) verified clean of Ordinals and Runes.`;
    return (
      <Col gap="2">
        {header}
        {heuristic ? null : (
          <Value tone="muted" fontSize="2">
            {summaryText}
          </Value>
        )}
      </Col>
    );
  }
  return (
    <Col gap="2">
      {header}
      <Badge tone="info">{`${coins.protected.length} protected coin(s) held back`}</Badge>
      {coins.protected.map((coin) => (
        <ProtectedCoinCard
          key={coin.outpoint}
          coin={coin}
          busy={busy}
          onStartMove={onStartMove}
          onRequestUnprotect={onRequestUnprotect}
        />
      ))}
    </Col>
  );
}

export interface BtcProtectionPanelProps {
  loading: boolean;
  coins: InspectedBtcCoins | null;
  movingCoin: ProtectedBtcCoin | null;
  moveRecipient: string;
  busy: boolean;
  moveLocked: boolean;
  moveLoading: boolean;
  /** The asset waiting on the unprotect confirmation, if any. */
  confirmingUnprotect: UnprotectedAsset | null;
  unprotectedAssets: readonly UnprotectedAsset[];
  onStartMove: (coin: ProtectedBtcCoin) => void;
  onRequestUnprotect: (asset: UnprotectedAsset) => void;
  onConfirmUnprotect: () => void;
  onCancelUnprotect: () => void;
  onReprotect: (assetId: string) => void;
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
  moveLocked,
  moveLoading,
  confirmingUnprotect,
  unprotectedAssets,
  onStartMove,
  onRequestUnprotect,
  onConfirmUnprotect,
  onCancelUnprotect,
  onReprotect,
  onChangeMoveRecipient,
  onSubmitMove,
  onCancelMove,
}: BtcProtectionPanelProps) {
  return (
    <Card title="Ordinals & Runes protection" gap="2">
      <ProtectionStatusBody
        loading={loading}
        coins={coins}
        busy={busy}
        onStartMove={onStartMove}
        onRequestUnprotect={(asset) => onRequestUnprotect({ id: asset.id, label: asset.label })}
      />
      {confirmingUnprotect === null ? null : (
        <UnprotectConfirm
          asset={confirmingUnprotect}
          busy={busy}
          onConfirm={onConfirmUnprotect}
          onCancel={onCancelUnprotect}
        />
      )}
      <UnprotectedAssetList assets={unprotectedAssets} busy={busy} onReprotect={onReprotect} />
      {movingCoin !== null ? (
        <MoveProtectedCoinForm
          coin={movingCoin}
          recipient={moveRecipient}
          busy={busy}
          locked={moveLocked}
          loading={moveLoading}
          onChangeRecipient={onChangeMoveRecipient}
          onSubmit={onSubmitMove}
          onCancel={onCancelMove}
        />
      ) : null}
    </Card>
  );
}
