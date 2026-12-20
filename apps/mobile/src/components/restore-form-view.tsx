import type { RestorePhraseValidation } from '@/lib/restore-flow';
import {
  ActionButton,
  ActionButtonText,
  Badge,
  Button,
  Card,
  Col,
  Label,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import { TextArea } from '@tamagui/input';
import { Platform, View } from 'react-native';
import { ScrollView } from 'tamagui';

/**
 * Props that stop the keyboard, spellcheck and autofill services from
 * learning or offering the phrase. `visible-password` is the Android
 * keyboard type that turns off suggestions and the keyboard's own history.
 */
export interface PhraseInputPrivacyProps {
  autoComplete: 'off';
  autoCorrect: false;
  autoCapitalize: 'none';
  spellCheck: false;
  importantForAutofill: 'no';
  textContentType: 'none';
  keyboardType: 'visible-password' | 'default';
}

export function phraseInputPrivacyProps(os: string): PhraseInputPrivacyProps {
  return {
    autoComplete: 'off',
    autoCorrect: false,
    autoCapitalize: 'none',
    spellCheck: false,
    importantForAutofill: 'no',
    textContentType: 'none',
    keyboardType: os === 'android' ? 'visible-password' : 'default',
  };
}

export interface HoldToRestoreButtonProps {
  disabled: boolean;
  busy: boolean;
  progress: number;
  onPressIn: () => void;
  onPressOut: () => void;
}

function resolveHoldLabel(busy: boolean, progress: number): string {
  if (busy) return 'restoring keys…';
  if (progress > 0 && progress < 1) return 'keep holding to overwrite…';
  return 'hold to restore & replace keys';
}

export function HoldToRestoreButton({
  disabled,
  busy,
  progress,
  onPressIn,
  onPressOut,
}: HoldToRestoreButtonProps) {
  return (
    <Col gap="2">
      <ActionButton
        tone="danger"
        disabled={disabled}
        onPressIn={disabled ? undefined : onPressIn}
        onPressOut={disabled ? undefined : onPressOut}
      >
        <ActionButtonText tone="danger">{resolveHoldLabel(busy, progress)}</ActionButtonText>
      </ActionButton>
      <View style={{ height: 2, backgroundColor: terminalDark.muted }}>
        <View
          style={{
            height: 2,
            width: `${Math.round(progress * 100)}%`,
            backgroundColor: terminalDark.destructive,
          }}
        />
      </View>
    </Col>
  );
}

export interface RestoreFormViewProps {
  input: string;
  wordCount: number;
  validation: RestorePhraseValidation;
  showChecksumError: boolean;
  restoreError: string | null;
  busy: boolean;
  holdProgress: number;
  topInset: number;
  bottomInset: number;
  onChangeInput: (text: string) => void;
  onHoldStart: () => void;
  onHoldCancel: () => void;
  onCancel: () => void;
  /** False until screenshot blocking has been switched on (or has failed). */
  inputReady: boolean;
  /** Set when screenshot blocking could not be switched on. */
  guardWarning: string | null;
  /** An unverified phrase would be overwritten: ask for an explicit acknowledgement. */
  requiresLossAck: boolean;
  lossAcknowledged: boolean;
  onToggleLossAck: () => void;
  /** The device has no passcode or biometrics: ask before going on. */
  deviceAckNeeded: boolean;
  onAcknowledgeDevice: () => void;
  onDismissDeviceAck: () => void;
}

interface LossAcknowledgementProps {
  acknowledged: boolean;
  disabled: boolean;
  onToggle: () => void;
}

export function LossAcknowledgement({
  acknowledged,
  disabled,
  onToggle,
}: LossAcknowledgementProps) {
  return (
    <Card title="Current wallet not backed up" borderColor="destructive">
      <Value fontSize="3">
        You have not confirmed a backup of the current phrase. If you restore now, the current
        wallet and any funds in it are gone for good.
      </Value>
      <Button
        testID="restore-loss-ack"
        variant={acknowledged ? 'danger' : 'secondary'}
        role="checkbox"
        aria-checked={acknowledged}
        accessibilityState={{ checked: acknowledged }}
        disabled={disabled}
        onPress={onToggle}
      >
        {acknowledged
          ? 'Confirmed: I will lose the current wallet'
          : 'I will lose the current wallet'}
      </Button>
    </Card>
  );
}

interface DeviceAcknowledgementProps {
  onContinue: () => void;
  onCancel: () => void;
}

export function DeviceAcknowledgement({ onContinue, onCancel }: DeviceAcknowledgementProps) {
  return (
    <Card title="No device lock detected" borderColor="warning">
      <Badge tone="warning">Device unprotected</Badge>
      <Value fontSize="3">
        This device has no passcode or biometrics, so anyone holding it could replace your keys.
        Consider turning on a device lock first.
      </Value>
      <Button variant="primary" onPress={onContinue}>
        I understand, restore
      </Button>
      <Button variant="ghost" onPress={onCancel}>
        Cancel
      </Button>
    </Card>
  );
}

function resolveInputBorderColor(showChecksumError: boolean, valid: boolean): string {
  if (showChecksumError) return 'destructive';
  if (valid) return 'success';
  return 'input';
}

interface RestorePhraseHintProps {
  wordCount: number;
  validation: RestorePhraseValidation;
  showChecksumError: boolean;
}

function RestorePhraseHint({ wordCount, validation, showChecksumError }: RestorePhraseHintProps) {
  if (wordCount === 0) {
    return (
      <Value tone="muted" fontSize="2">
        Words can be separated by spaces or line breaks. Extra spaces and capitalization are
        ignored.
      </Value>
    );
  }
  if (validation.ok) {
    return (
      <Value tone="positive" fontSize="2">
        Valid {validation.wordCount}-word BIP-39 phrase. Hold below to replace local keys.
      </Value>
    );
  }
  return (
    <Value tone={showChecksumError ? 'negative' : 'muted'} fontSize="2">
      {validation.error}
    </Value>
  );
}

export function RestoreFormView({
  input,
  wordCount,
  validation,
  showChecksumError,
  restoreError,
  busy,
  holdProgress,
  topInset,
  bottomInset,
  onChangeInput,
  onHoldStart,
  onHoldCancel,
  onCancel,
  inputReady,
  guardWarning,
  requiresLossAck,
  lossAcknowledged,
  onToggleLossAck,
  deviceAckNeeded,
  onAcknowledgeDevice,
  onDismissDeviceAck,
}: RestoreFormViewProps) {
  const holdDisabled = !validation.ok || busy || (requiresLossAck && !lossAcknowledged);
  return (
    <ScrollView flex={1} backgroundColor="background" keyboardShouldPersistTaps="handled">
      <Col padding="4" paddingTop={topInset + 16} paddingBottom={bottomInset + 24} gap="4">
        <Row justifyContent="space-between" gap="2">
          <Value fontWeight="600">Restore recovery phrase</Value>
          {validation.ok ? (
            <Badge tone="success">{`${validation.wordCount} words`}</Badge>
          ) : (
            <Badge tone="warning">Self-custody</Badge>
          )}
        </Row>

        <Card title="Overwrite warning" borderColor="warning">
          <Badge tone="warning">Replaces local keys</Badge>
          <Value fontSize="3">
            Restoring replaces the Bitcoin, Stacks, Ethereum, Solana and Sui keys stored on this
            device. Back up the current phrase first.
          </Value>
          <Value tone="muted" fontSize="2">
            If you signed in with email, the Ethereum and Solana accounts from that sign-in stay as
            they are.
          </Value>
        </Card>

        {guardWarning === null ? null : (
          <Card borderColor="warning" gap="1">
            <Badge tone="warning">Screenshots not blocked</Badge>
            <Value tone="muted" fontSize="2">
              {guardWarning}
            </Value>
          </Card>
        )}

        {requiresLossAck ? (
          <LossAcknowledgement
            acknowledged={lossAcknowledged}
            disabled={busy}
            onToggle={onToggleLossAck}
          />
        ) : null}

        {deviceAckNeeded ? (
          <DeviceAcknowledgement onContinue={onAcknowledgeDevice} onCancel={onDismissDeviceAck} />
        ) : null}

        {restoreError === null ? null : (
          <Card borderColor="destructive" gap="1">
            <Badge tone="danger">Restore failed</Badge>
            <Value tone="negative" fontSize="2">
              {restoreError}
            </Value>
          </Card>
        )}

        <Card title="Recovery phrase">
          <Row justifyContent="space-between" gap="2">
            <Label>12 or 24 words</Label>
            <Label>{`${wordCount} / 12 or 24 words`}</Label>
          </Row>

          <TextArea
            testID="restore-phrase-input"
            value={input}
            onChangeText={onChangeInput}
            placeholder={
              inputReady
                ? 'Enter or paste your recovery phrase separated by spaces'
                : 'Preparing a private input…'
            }
            {...phraseInputPrivacyProps(Platform.OS)}
            numberOfLines={4}
            minHeight={112}
            backgroundColor="card"
            borderColor={resolveInputBorderColor(showChecksumError, validation.ok)}
            borderWidth={1}
            color="foreground"
            fontFamily="mono"
            fontSize="3"
            padding="3"
            textAlignVertical="top"
            disabled={busy || !inputReady}
          />

          <RestorePhraseHint
            wordCount={wordCount}
            validation={validation}
            showChecksumError={showChecksumError}
          />

          <HoldToRestoreButton
            disabled={holdDisabled}
            busy={busy}
            progress={holdProgress}
            onPressIn={onHoldStart}
            onPressOut={onHoldCancel}
          />
        </Card>

        <Button variant="ghost" disabled={busy} onPress={onCancel}>
          Cancel
        </Button>
      </Col>
    </ScrollView>
  );
}
