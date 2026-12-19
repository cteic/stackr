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
import { View } from 'react-native';
import { ScrollView } from 'tamagui';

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
}: RestoreFormViewProps) {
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
            Replacing your current Bitcoin, Stacks and Sui keys on this device. Make sure you backed
            up the current phrase first.
          </Value>
          <Value tone="muted" fontSize="2">
            Ethereum and Solana keys are managed by your email sign-in and are not affected.
          </Value>
        </Card>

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
            value={input}
            onChangeText={onChangeInput}
            placeholder="Enter or paste your recovery phrase separated by spaces"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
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
            disabled={busy}
          />

          <RestorePhraseHint
            wordCount={wordCount}
            validation={validation}
            showChecksumError={showChecksumError}
          />

          <HoldToRestoreButton
            disabled={!validation.ok || busy}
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
