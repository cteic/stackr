import type { Chain } from '@stackr/models';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'tamagui';

import { createHoldToConfirm } from '../hold-to-confirm';
import { ActionButton, ActionButtonText, Col, Label, Panel, Row, Value } from '../primitives';
import { Badge } from './badge';
import { Button } from './button';
import { ChainBadge } from './chain-badge';

export interface SignRequestField {
  label: string;
  value: string;
}

export interface SignRequestSheetProps {
  /** Requesting dapp or peer label, e.g. `app.uniswap.org` or `Paired device · 9a2f0b1c`. */
  origin: string;
  /**
   * False when `origin` could not be cryptographically verified (e.g. an
   * anonymous pairing channel). Renders a prominent warning banner.
   */
  originVerified?: boolean;
  /** Number of pending requests in the queue; displays `1 of N` when `> 1`. */
  queueCount?: number;
  chain: Chain;
  /** e.g. `Sign transaction` / `Sign message`. */
  title: string;
  /** One-line human-readable summary of the effect of signing. */
  summary: string;
  /** Decoded payload details — every request renders what is actually signed. */
  fields: SignRequestField[];
  /** Extra caution copy (e.g. opaque hex payload or unlimited approval). */
  warning?: string;
  /** Disables controls while the signer is executing. */
  busy?: boolean;
  /** How long approve must be held. */
  holdToConfirmMs?: number;
  onApprove: () => void;
  onReject: () => void;
}

/**
 * The signer surface. Approval is hold-to-confirm — a stray tap can never
 * sign — and requests carrying a payload warning require an explicit
 * acknowledgement step before hold-to-confirm unlocks.
 */
export function SignRequestSheet({
  origin,
  originVerified = true,
  queueCount = 1,
  chain,
  title,
  summary,
  fields,
  warning,
  busy = false,
  holdToConfirmMs = 1200,
  onApprove,
  onReject,
}: SignRequestSheetProps) {
  const [progress, setProgress] = useState(0);
  const [warningAcknowledged, setWarningAcknowledged] = useState(false);

  const needsAcknowledgement = warning !== undefined && !warningAcknowledged;

  const hold = useMemo(
    () =>
      createHoldToConfirm({
        holdMs: holdToConfirmMs,
        onConfirm: onApprove,
        onProgress: setProgress,
      }),
    [holdToConfirmMs, onApprove]
  );

  useEffect(() => hold.dispose, [hold]);

  return (
    <Panel gap="4">
      <Row justifyContent="space-between" gap="2">
        <ChainBadge chain={chain} />
        <Row gap="2">
          {queueCount > 1 ? <Badge tone="info">{`1 of ${queueCount}`}</Badge> : null}
          <Label>{origin}</Label>
        </Row>
      </Row>

      <Col gap="2">
        <Value emphasis>{title}</Value>
        <Value tone="muted">{summary}</Value>
      </Col>

      {originVerified ? null : (
        <Panel borderColor="warning" gap="1" testID="sign-origin-warning">
          <Badge tone="warning">Unverified requester</Badge>
          <Value tone="muted" fontSize="2">
            Stackr cannot confirm who sent this. Only approve if you started this request on a
            device you trust.
          </Value>
        </Panel>
      )}

      {fields.length === 0 ? null : (
        <Col gap="3">
          {fields.map((field, index) => {
            const stackVertically = field.value.includes('\n') || field.value.length > 40;
            if (stackVertically) {
              return (
                <Col key={`${field.label}-${index}`} gap="1">
                  <Label>{field.label}</Label>
                  <Value fontSize="2">{field.value}</Value>
                </Col>
              );
            }
            return (
              <Row key={`${field.label}-${index}`} justifyContent="space-between" gap="3">
                <Label>{field.label}</Label>
                <Value flexShrink={1} textAlign="right">
                  {field.value}
                </Value>
              </Row>
            );
          })}
        </Col>
      )}

      {warning !== undefined ? (
        <Panel borderColor="warning" gap="1" testID="sign-payload-warning">
          <Badge tone="warning">Check before signing</Badge>
          <Value tone="warning" fontSize="2">
            {warning}
          </Value>
        </Panel>
      ) : null}

      <Col gap="2">
        <Button variant="danger" disabled={busy} onPress={onReject} testID="sign-reject">
          Reject
        </Button>

        {needsAcknowledgement ? (
          <Button
            variant="secondary"
            disabled={busy}
            onPress={() => setWarningAcknowledged(true)}
            testID="sign-acknowledge-warning"
          >
            I checked this — unlock approval
          </Button>
        ) : (
          <>
            <ActionButton
              tone="primary"
              disabled={busy}
              role="button"
              aria-disabled={busy}
              accessibilityState={{ disabled: busy, busy }}
              tabIndex={busy ? -1 : 0}
              onPressIn={busy ? undefined : hold.start}
              onPressOut={hold.cancel}
              testID="sign-approve"
            >
              <ActionButtonText tone="primary">
                {busy
                  ? 'signing…'
                  : progress > 0 && progress < 1
                    ? 'keep holding…'
                    : 'hold to approve'}
              </ActionButtonText>
            </ActionButton>
            <View height={2} backgroundColor="muted">
              <View height={2} width={`${Math.round(progress * 100)}%`} backgroundColor="primary" />
            </View>
          </>
        )}
      </Col>
    </Panel>
  );
}
