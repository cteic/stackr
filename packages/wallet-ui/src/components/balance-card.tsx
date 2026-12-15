import { chainMeta, type Chain } from '@stackr/models';

import { HIDDEN_VALUE } from '../format';
import { Col, Panel, Row, Value } from '../primitives';
import { Badge } from './badge';
import { Button } from './button';
import { ChainBadge } from './chain-badge';
import { CopyButton, type CopyText } from './copy-button';
import { MonoValue } from './mono-value';

export interface BalanceCardProps {
  chain: Chain;
  /** Display-ready decimal balance (base-unit math happens in services). */
  balance: string;
  /** Display-ready fiat value, already currency-formatted. */
  fiatValue?: string;
  /** Optional 24h change text, e.g. `+2.4%`. */
  changeText?: string;
  /** Direction for `changeText` tone. */
  changeDirection?: 'positive' | 'negative';
  address?: string;
  /** When provided with `address`, renders a `CopyButton` for receiving funds. */
  onCopyAddress?: CopyText;
  /** When provided with `address`, renders a `Receive` button alongside the copy action. */
  onReceive?: () => void;
  /** When provided with `address`, renders a `Send` button alongside Receive. */
  onSend?: () => void;
  /** Privacy mode: mask every amount. */
  hidden?: boolean;
}

/** One chain's balance — the wallet home screen is a stack of these. */
export function BalanceCard({
  chain,
  balance,
  fiatValue,
  changeText,
  changeDirection,
  address,
  onCopyAddress,
  onReceive,
  onSend,
  hidden = false,
}: BalanceCardProps) {
  const { name, symbol } = chainMeta[chain];

  return (
    <Panel gap="$3">
      <Row justifyContent="space-between" gap="$2">
        <ChainBadge chain={chain} />
        {changeText !== undefined ? (
          <Badge tone={changeDirection === 'positive' ? 'success' : 'danger'}>{changeText}</Badge>
        ) : null}
      </Row>

      <Col gap="$1">
        <Value emphasis>{hidden ? HIDDEN_VALUE : `${balance} ${symbol}`}</Value>
        {fiatValue !== undefined ? (
          <Value tone="muted">{hidden ? HIDDEN_VALUE : fiatValue}</Value>
        ) : null}
      </Col>

      {address !== undefined ? (
        <Row justifyContent="space-between" gap="$2" flexWrap="wrap">
          <MonoValue value={address} head={8} tail={4} />
          {onSend !== undefined || onReceive !== undefined || onCopyAddress !== undefined ? (
            <Row gap="$2">
              {onSend !== undefined ? (
                <Button variant="primary" size="sm" onPress={onSend}>
                  Send
                </Button>
              ) : null}
              {onReceive !== undefined ? (
                <Button variant="secondary" size="sm" onPress={onReceive}>
                  Receive
                </Button>
              ) : null}
              {onCopyAddress !== undefined ? (
                <CopyButton
                  value={address}
                  label="Copy"
                  context={`${name} address`}
                  copy={onCopyAddress}
                />
              ) : null}
            </Row>
          ) : null}
        </Row>
      ) : null}
    </Panel>
  );
}
