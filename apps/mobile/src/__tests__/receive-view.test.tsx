import { describe, expect, it, vi } from 'vitest';

import { findAll, textOf } from './tree';

vi.mock('react-native-qrcode-styled', () => ({ default: 'QRCodeStyled' }));
vi.mock('tamagui', () => ({ ScrollView: 'ScrollView', View: 'View' }));
vi.mock('@stackr/wallet-ui', () => ({
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  ChainBadge: 'ChainBadge',
  Col: 'Col',
  CopyButton: 'CopyButton',
  Label: 'Label',
  Row: 'Row',
  Value: 'Value',
}));

const { ReceiveView } = await import('../components/receive-view');

type ViewProps = Parameters<typeof ReceiveView>[0];

function props(overrides: Partial<ViewProps> = {}): ViewProps {
  return {
    request: { ok: true, chain: 'eth', address: '0x52908400098527886e0f7030069857d2e4169ee7' },
    topInset: 0,
    bottomInset: 0,
    onCopyAddress: vi.fn(async () => undefined),
    onShareAddress: vi.fn(),
    onBack: vi.fn(),
    ...overrides,
  };
}

function buyButtons(tree: unknown) {
  return findAll(
    tree,
    (element) => element.type === 'Button' && textOf(element) === 'Buy with card'
  );
}

describe('ReceiveView buy entry', () => {
  it('offers Buy with card and says the address is sent to stackr.ie', () => {
    const onBuy = vi.fn();
    const tree = ReceiveView(props({ onBuy }));
    const [button] = buyButtons(tree);
    expect(button?.props.onPress).toBe(onBuy);
    expect(textOf(tree)).toContain('sends it this address');
  });

  it('shows no buy entry when the chain has nothing to buy', () => {
    const tree = ReceiveView(props());
    expect(buyButtons(tree)).toHaveLength(0);
    expect(textOf(tree)).not.toContain('Swapped');
  });

  it('shows no buy entry on an invalid receive request', () => {
    const tree = ReceiveView(
      props({ request: { ok: false, error: 'Unknown chain' }, onBuy: vi.fn() })
    );
    expect(buyButtons(tree)).toHaveLength(0);
  });
});
