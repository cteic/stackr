import type { ReviewRow, SendResult, UnprotectedSpend } from '@/lib/send-flow';
import {
  ActionButton,
  ActionButtonText,
  Badge,
  Button,
  Card,
  Col,
  CopyButton,
  createHoldToConfirm,
  Label,
  MonoValue,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

export interface HoldToSendProps {
  disabled: boolean;
  busy: boolean;
  symbol: string;
  onConfirm: () => void;
}

function holdLabel(busy: boolean, progress: number, symbol: string): string {
  if (busy) return `Sending ${symbol}…`;
  if (progress > 0 && progress < 1) return 'Keep holding to send…';
  return `Hold to sign & send ${symbol}`;
}

export function HoldToSend({ disabled, busy, symbol, onConfirm }: HoldToSendProps) {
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
  useEffect(() => {
    if (disabled) hold.cancel();
  }, [disabled, hold]);

  return (
    <Col gap="2">
      <ActionButton
        tone="primary"
        disabled={disabled}
        onPressIn={disabled ? undefined : hold.start}
        onPressOut={disabled ? undefined : hold.cancel}
      >
        <ActionButtonText tone="primary">{holdLabel(busy, progress, symbol)}</ActionButtonText>
      </ActionButton>
      <View style={{ height: 2, backgroundColor: terminalDark.muted }}>
        <View
          style={{
            height: 2,
            width: `${Math.round(progress * 100)}%`,
            backgroundColor: terminalDark.primary,
          }}
        />
      </View>
    </Col>
  );
}

interface AcknowledgeButtonProps {
  testID: string;
  acknowledged: boolean;
  disabled: boolean;
  label: string;
  onToggle: () => void;
}

export function AcknowledgeButton({
  testID,
  acknowledged,
  disabled,
  label,
  onToggle,
}: AcknowledgeButtonProps) {
  return (
    <Button
      testID={testID}
      size="sm"
      variant={acknowledged ? 'primary' : 'secondary'}
      role="checkbox"
      aria-checked={acknowledged}
      accessibilityState={{ checked: acknowledged }}
      disabled={disabled}
      onPress={onToggle}
    >
      {acknowledged ? `Confirmed: ${label}` : label}
    </Button>
  );
}

export interface SendReviewCardProps {
  title?: string;
  rows: readonly ReviewRow[];
  symbol: string;
  busy: boolean;
  /** Set when BTC coin protection is the size rule only; the send needs an acknowledgement. */
  protectionNotice: string | null;
  /** A plain one-line notice under the rows; it needs no acknowledgement. */
  notice?: string;
  heuristicAcknowledged: boolean;
  onToggleHeuristicAck: () => void;
  unprotectedSpends: readonly UnprotectedSpend[];
  unprotectedAcknowledged: boolean;
  onToggleUnprotectedAck: () => void;
  onConfirm: () => void;
  onEdit: () => void;
}

/** Whether every acknowledgement this send needs has been given. */
export function reviewReady(params: {
  protectionNotice: string | null;
  heuristicAcknowledged: boolean;
  unprotectedSpends: readonly UnprotectedSpend[];
  unprotectedAcknowledged: boolean;
}): boolean {
  if (params.protectionNotice !== null && !params.heuristicAcknowledged) return false;
  if (params.unprotectedSpends.length > 0 && !params.unprotectedAcknowledged) return false;
  return true;
}

export function SendReviewCard({
  title = 'Review send',
  rows,
  symbol,
  busy,
  protectionNotice,
  notice,
  heuristicAcknowledged,
  onToggleHeuristicAck,
  unprotectedSpends,
  unprotectedAcknowledged,
  onToggleUnprotectedAck,
  onConfirm,
  onEdit,
}: SendReviewCardProps) {
  const ready = reviewReady({
    protectionNotice,
    heuristicAcknowledged,
    unprotectedSpends,
    unprotectedAcknowledged,
  });
  const assetLabels = unprotectedSpends.flatMap((spend) => spend.assets.map((a) => a.label));

  return (
    <Card title={title} borderColor="primary" gap="3">
      <Col gap="2">
        {rows.map((row) => (
          <Row key={row.label} justifyContent="space-between" alignItems="flex-start" gap="3">
            <Label>{row.label}</Label>
            <Value fontSize="3" flexShrink={1} textAlign="right">
              {row.value}
            </Value>
          </Row>
        ))}
      </Col>

      {notice === undefined ? null : (
        <Value testID="send-review-notice" fontSize="2">
          {notice}
        </Value>
      )}

      {protectionNotice === null ? null : (
        <Col gap="2">
          <Badge tone="warning">Size rule protection only</Badge>
          <Value tone="muted" fontSize="2">
            {protectionNotice}
          </Value>
          <AcknowledgeButton
            testID="send-heuristic-ack"
            acknowledged={heuristicAcknowledged}
            disabled={busy}
            label="I accept this risk for this send"
            onToggle={onToggleHeuristicAck}
          />
        </Col>
      )}

      {unprotectedSpends.length === 0 ? null : (
        <Col gap="2">
          <Badge tone="danger">Spends unprotected assets</Badge>
          <Value fontSize="2">
            {`This send spends coins holding ${assetLabels.join(', ')}. They go to the recipient with the bitcoin.`}
          </Value>
          <AcknowledgeButton
            testID="send-unprotected-ack"
            acknowledged={unprotectedAcknowledged}
            disabled={busy}
            label="Send these assets too"
            onToggle={onToggleUnprotectedAck}
          />
        </Col>
      )}

      <HoldToSend disabled={busy || !ready} busy={busy} symbol={symbol} onConfirm={onConfirm} />
      <Button variant="ghost" size="sm" disabled={busy} onPress={onEdit}>
        Edit
      </Button>
    </Card>
  );
}

export interface SendResultCardProps {
  result: Exclude<SendResult, { status: 'accepted' }>;
  busy: boolean;
  onRebroadcast: () => void;
  onCheckActivity: () => void;
  onDismiss: () => void;
}

/** A send that did not clearly succeed: refused, or with no definite answer. */
export function SendResultCard({
  result,
  busy,
  onRebroadcast,
  onCheckActivity,
  onDismiss,
}: SendResultCardProps) {
  if (result.status === 'rejected') {
    return (
      <Card borderColor="destructive" gap="2">
        <Badge tone="danger">Not sent</Badge>
        <Value tone="negative" fontSize="2">
          {result.reason}
        </Value>
        <Value tone="muted" fontSize="2">
          Nothing left your wallet. Fix the details and review again.
        </Value>
        <Button variant="ghost" size="sm" onPress={onDismiss}>
          Dismiss
        </Button>
      </Card>
    );
  }
  return (
    <Card borderColor="warning" gap="2">
      <Badge tone="warning">May have been sent</Badge>
      <Value fontSize="2">
        The network did not confirm this send, but it may have gone through. Check your activity
        before doing anything else. Sending the same payment again is blocked.
      </Value>
      <Value tone="muted" fontSize="2">
        {result.reason}
      </Value>
      <Row gap="2" flexWrap="wrap">
        <Button variant="primary" size="sm" disabled={busy} onPress={onRebroadcast}>
          Send same transaction again
        </Button>
        <Button variant="secondary" size="sm" disabled={busy} onPress={onCheckActivity}>
          Check activity
        </Button>
      </Row>
    </Card>
  );
}

export interface SendSentCardProps {
  result: Extract<SendResult, { status: 'accepted' }>;
  copy: (value: string) => Promise<void>;
  onDone: () => void;
}

/** Shown once the network has the transaction, after a first send or a repeat. */
export function SendSentCard({ result, copy, onDone }: SendSentCardProps) {
  return (
    <Card title="Sent" borderColor="success">
      <Badge tone="success">Sent</Badge>
      <Col gap="1">
        <Label>Transaction ID</Label>
        <MonoValue value={result.txid} head={12} tail={10} />
      </Col>
      {result.feeDisplay === '' ? null : (
        <Col gap="1">
          <Label>Network fee</Label>
          <Value fontSize="3">{result.feeDisplay}</Value>
        </Col>
      )}
      <Row justifyContent="space-between" gap="2">
        <CopyButton value={result.txid} label="Copy txid" copy={copy} />
        <Button variant="primary" size="sm" onPress={onDone}>
          Done
        </Button>
      </Row>
    </Card>
  );
}
