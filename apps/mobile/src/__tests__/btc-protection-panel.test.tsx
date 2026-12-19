import type { BtcCoinAsset, ProtectedBtcCoin } from '@stackr/services';
import { describe, expect, it, vi } from 'vitest';

import { findAll, findByType, textOf } from './tree';

vi.mock('@stackr/wallet-ui', () => ({
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  Col: 'Col',
  Field: 'Field',
  MonoValue: 'MonoValue',
  Row: 'Row',
  Value: 'Value',
}));

const {
  BtcProtectionPanel,
  ProtectedCoinCard,
  ProtectionStatusBody,
  UnprotectConfirm,
  UnprotectedAssetList,
} = await import('../components/btc-protection-panel');

type PanelProps = Parameters<typeof BtcProtectionPanel>[0];

const INSCRIPTION: BtcCoinAsset = { kind: 'inscription', id: 'ins-1', label: 'Inscription #1' };

const COIN: ProtectedBtcCoin = {
  utxo: { txid: 'a'.repeat(64), vout: 0, valueSats: 546n, confirmed: true },
  outpoint: `${'a'.repeat(64)}:0`,
  assets: [INSCRIPTION],
  remainingProtectedAssets: [INSCRIPTION],
  reasons: ['Carries 1 inscription'],
  canMoveSafely: true,
};

function props(overrides: Partial<PanelProps> = {}): PanelProps {
  return {
    loading: false,
    coins: null,
    movingCoin: null,
    moveRecipient: '',
    busy: false,
    moveLocked: false,
    moveLoading: false,
    confirmingUnprotect: null,
    unprotectedAssets: [],
    onStartMove: vi.fn(),
    onRequestUnprotect: vi.fn(),
    onConfirmUnprotect: vi.fn(),
    onCancelUnprotect: vi.fn(),
    onReprotect: vi.fn(),
    onChangeMoveRecipient: vi.fn(),
    onSubmitMove: vi.fn(),
    onCancelMove: vi.fn(),
    ...overrides,
  };
}

function buttonWithText(tree: unknown, text: string) {
  return findAll(tree, (el) => el.type === 'Button' && textOf(el) === text)[0];
}

describe('unprotect flow', () => {
  it('asks for confirmation instead of unprotecting on the first tap', () => {
    const onRequestUnprotect = vi.fn();
    const card = ProtectedCoinCard({
      coin: COIN,
      busy: false,
      onStartMove: vi.fn(),
      onRequestUnprotect,
    });
    const tap = buttonWithText(card, 'Unprotect Inscription #1')?.props.onPress;
    if (typeof tap === 'function') tap();
    expect(onRequestUnprotect).toHaveBeenCalledWith(INSCRIPTION);
  });

  it('names the asset in the confirmation and only unprotects on confirm', () => {
    const asset = { id: 'ins-1', label: 'Inscription #1' };
    const onConfirmUnprotect = vi.fn();
    const panel = BtcProtectionPanel(props({ confirmingUnprotect: asset, onConfirmUnprotect }));
    const dialog = findByType(panel, UnprotectConfirm)[0];
    expect(dialog?.props.asset).toEqual(asset);

    const confirm = UnprotectConfirm({
      asset,
      busy: false,
      onConfirm: onConfirmUnprotect,
      onCancel: vi.fn(),
    });
    expect(textOf(confirm)).toContain('Inscription #1 goes with it');
    const press = buttonWithText(confirm, 'Unprotect Inscription #1')?.props.onPress;
    if (typeof press === 'function') press();
    expect(onConfirmUnprotect).toHaveBeenCalledTimes(1);
  });

  it('lists unprotected assets with a way to protect them again', () => {
    const onReprotect = vi.fn();
    const list = UnprotectedAssetList({
      assets: [{ id: 'ins-1', label: 'Inscription #1' }],
      busy: false,
      onReprotect,
    });
    const press = buttonWithText(list, 'Protect again')?.props.onPress;
    if (typeof press === 'function') press();
    expect(onReprotect).toHaveBeenCalledWith('ins-1');
  });
});

describe('protection status', () => {
  const base = { cardinal: [], spendable: [], protected: [] };

  it('shows the size-rule notice instead of pausing sends when no indexer is set up', () => {
    const body = ProtectionStatusBody({
      loading: false,
      busy: false,
      onStartMove: vi.fn(),
      onRequestUnprotect: vi.fn(),
      coins: {
        ...base,
        protectionMode: 'heuristic',
        verificationStatus: 'unconfigured',
        verificationReason: 'No Ordinals or Runes indexer is set up.',
      },
    });
    const copy = textOf(body);
    expect(copy).toContain('Size rule protection');
    expect(copy).not.toContain('Sends paused');
  });

  it('keeps sends paused with a clear message when a configured indexer fails', () => {
    const body = ProtectionStatusBody({
      loading: false,
      busy: false,
      onStartMove: vi.fn(),
      onRequestUnprotect: vi.fn(),
      coins: {
        ...base,
        protectionMode: 'unavailable',
        verificationStatus: 'failed',
        verificationReason: 'indexer timed out',
      },
    });
    const copy = textOf(body);
    expect(copy).toContain('Sends paused: asset check failed');
    expect(copy).toContain('indexer timed out');
  });
});
