import { describe, expect, it, vi } from 'vitest';

import { findByType, textOf } from './tree';

function MockTextArea() {
  return null;
}

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, View: 'View' }));
vi.mock('tamagui', () => ({ ScrollView: 'ScrollView' }));
vi.mock('@tamagui/input', () => ({ TextArea: MockTextArea }));
vi.mock('@stackr/wallet-ui', () => ({
  ActionButton: 'ActionButton',
  ActionButtonText: 'ActionButtonText',
  Badge: 'Badge',
  Button: 'Button',
  Card: 'Card',
  Col: 'Col',
  Label: 'Label',
  Row: 'Row',
  terminalDark: { muted: '#111', destructive: '#f00' },
  Value: 'Value',
}));

const {
  DeviceAcknowledgement,
  HoldToRestoreButton,
  LossAcknowledgement,
  RestoreFormView,
  phraseInputPrivacyProps,
} = await import('../components/restore-form-view');

type ViewProps = Parameters<typeof RestoreFormView>[0];

function props(overrides: Partial<ViewProps> = {}): ViewProps {
  return {
    input: 'abandon x12',
    wordCount: 12,
    validation: { ok: true, phrase: 'abandon x12', wordCount: 12 },
    showChecksumError: false,
    restoreError: null,
    busy: false,
    holdProgress: 0,
    topInset: 0,
    bottomInset: 0,
    onChangeInput: vi.fn(),
    onHoldStart: vi.fn(),
    onHoldCancel: vi.fn(),
    onCancel: vi.fn(),
    inputReady: true,
    guardWarning: null,
    requiresLossAck: false,
    lossAcknowledged: false,
    onToggleLossAck: vi.fn(),
    deviceAckNeeded: false,
    onAcknowledgeDevice: vi.fn(),
    onDismissDeviceAck: vi.fn(),
    ...overrides,
  };
}

function holdDisabled(tree: unknown): unknown {
  return findByType(tree, HoldToRestoreButton)[0]?.props.disabled;
}

describe('RestoreFormView gate', () => {
  it('keeps hold-to-restore disabled until the loss is acknowledged', () => {
    const blocked = RestoreFormView(props({ requiresLossAck: true }));
    expect(findByType(blocked, LossAcknowledgement)).toHaveLength(1);
    expect(holdDisabled(blocked)).toBe(true);

    const acknowledged = RestoreFormView(props({ requiresLossAck: true, lossAcknowledged: true }));
    expect(holdDisabled(acknowledged)).toBe(false);
  });

  it('shows no loss step when the current backup is verified', () => {
    const tree = RestoreFormView(props());
    expect(findByType(tree, LossAcknowledgement)).toHaveLength(0);
    expect(holdDisabled(tree)).toBe(false);
  });

  it('asks before restoring on a device with no lock', () => {
    const tree = RestoreFormView(props({ deviceAckNeeded: true }));
    expect(findByType(tree, DeviceAcknowledgement)).toHaveLength(1);
  });

  it('keeps the phrase box disabled until screenshot blocking is on, and warns if it failed', () => {
    const pending = RestoreFormView(props({ inputReady: false }));
    expect(findByType(pending, MockTextArea)[0]?.props.disabled).toBe(true);

    const warned = RestoreFormView(
      props({ guardWarning: 'Make sure nobody can see your screen.' })
    );
    expect(findByType(warned, MockTextArea)[0]?.props.disabled).toBe(false);
    expect(textOf(warned)).toContain('Screenshots not blocked');
  });

  it('turns off autofill, suggestions and keyboard learning on the phrase box', () => {
    const input = findByType(RestoreFormView(props()), MockTextArea)[0];
    expect(input?.props).toMatchObject({
      autoComplete: 'off',
      autoCorrect: false,
      autoCapitalize: 'none',
      spellCheck: false,
      importantForAutofill: 'no',
      textContentType: 'none',
      keyboardType: 'visible-password',
    });
    expect(phraseInputPrivacyProps('ios').keyboardType).toBe('default');
  });

  it('says which keys a restore replaces', () => {
    const copy = textOf(RestoreFormView(props()));
    expect(copy).toContain('Bitcoin, Stacks, Ethereum, Solana and Sui keys stored on this');
    expect(copy).not.toContain('are not affected');
  });
});
