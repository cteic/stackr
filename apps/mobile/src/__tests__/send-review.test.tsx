import { describe, expect, it, vi } from 'vitest';

import { findByType, textOf } from './tree';

vi.mock('react-native', () => ({ View: 'View' }));
vi.mock('@stackr/wallet-ui', () => ({
  ActionButton: 'ActionButton',
  ActionButtonText: 'ActionButtonText',
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  Col: 'Col',
  CopyButton: 'CopyButton',
  createHoldToConfirm: vi.fn(),
  Label: 'Label',
  MonoValue: 'MonoValue',
  Row: 'Row',
  terminalDark: { muted: '#111', primary: '#0f0' },
  Value: 'Value',
}));

const { AcknowledgeButton, HoldToSend, SendResultCard, SendReviewCard, SendSentCard } =
  await import('../components/send-review');

type ReviewProps = Parameters<typeof SendReviewCard>[0];

const ROWS = [
  { label: 'Amount', value: '0.0005 BTC' },
  { label: 'Network fee', value: '0.00000775 BTC (775 sats)' },
  { label: 'Total from wallet', value: '0.00050775 BTC' },
];

function props(overrides: Partial<ReviewProps> = {}): ReviewProps {
  return {
    rows: ROWS,
    symbol: 'BTC',
    busy: false,
    protectionNotice: null,
    heuristicAcknowledged: false,
    onToggleHeuristicAck: vi.fn(),
    unprotectedSpends: [],
    unprotectedAcknowledged: false,
    onToggleUnprotectedAck: vi.fn(),
    onConfirm: vi.fn(),
    onEdit: vi.fn(),
    ...overrides,
  };
}

function holdDisabled(tree: unknown): unknown {
  return findByType(tree, HoldToSend)[0]?.props.disabled;
}

describe('SendReviewCard', () => {
  it('shows the fee and total next to the hold-to-send control', () => {
    const tree = SendReviewCard(props());
    const copy = textOf(tree);
    expect(copy).toContain('Network fee');
    expect(copy).toContain('0.00050775 BTC');
    expect(holdDisabled(tree)).toBe(false);
  });

  it('needs the size-rule acknowledgement before hold-to-send works', () => {
    const notice = 'No Ordinals or Runes indexer is set up.';
    const blocked = SendReviewCard(props({ protectionNotice: notice }));
    expect(textOf(blocked)).toContain(notice);
    expect(findByType(blocked, AcknowledgeButton)).toHaveLength(1);
    expect(holdDisabled(blocked)).toBe(true);

    const accepted = SendReviewCard(
      props({ protectionNotice: notice, heuristicAcknowledged: true })
    );
    expect(holdDisabled(accepted)).toBe(false);
  });

  it('names unprotected assets a send would spend and needs an acknowledgement', () => {
    const spends = [{ outpoint: 'aa:0', assets: [{ id: 'ins-1', label: 'Inscription #1' }] }];
    const blocked = SendReviewCard(props({ unprotectedSpends: spends }));
    expect(textOf(blocked)).toContain('Inscription #1');
    expect(holdDisabled(blocked)).toBe(true);

    expect(
      holdDisabled(
        SendReviewCard(props({ unprotectedSpends: spends, unprotectedAcknowledged: true }))
      )
    ).toBe(false);
  });
});

describe('SendResultCard', () => {
  const handlers = {
    busy: false,
    onRebroadcast: vi.fn(),
    onCheckActivity: vi.fn(),
    onDismiss: vi.fn(),
  };

  it('reads "Not sent" with the reason when the node refused', () => {
    const tree = SendResultCard({
      ...handlers,
      result: { status: 'rejected', chain: 'btc', reason: 'dust output' },
    });
    expect(textOf(tree)).toContain('Not sent');
    expect(textOf(tree)).toContain('dust output');
  });

  it('says an uncertain send may have gone through and offers the same bytes again', () => {
    const tree = SendResultCard({
      ...handlers,
      result: {
        status: 'uncertain',
        chain: 'btc',
        reason: 'no reply within 30s',
        pending: { chain: 'btc', signed: '0200' },
        feeDisplay: '0.0000077 BTC',
      },
    });
    const copy = textOf(tree);
    expect(copy).toContain('May have been sent');
    expect(copy).toContain('Send same transaction again');
    expect(copy).toContain('Sending the same payment again is blocked');
  });
});

describe('SendSentCard', () => {
  it('reads "Sent" with the transaction ID once the network has it', () => {
    const tree = SendSentCard({
      result: { status: 'accepted', chain: 'btc', txid: 'abc123', feeDisplay: '0.00001 BTC' },
      copy: () => Promise.resolve(),
      onDone: vi.fn(),
    });
    expect(textOf(tree)).toContain('Sent');
    expect(findByType(tree, 'MonoValue')[0]?.props.value).toBe('abc123');
  });
});
