import { validateMnemonic } from '@/lib/contracts/signer';
import { restoreLocalWallet } from '@/lib/local-wallet-singleton';
import { countMnemonicWords, validateRestorePhrase } from '@/lib/restore-flow';
import { createScreenGuard } from '@/lib/screen-guard';
import { useBackupStatus } from '@/lib/use-backup-status';
import {
  ActionButton,
  ActionButtonText,
  Badge,
  Button,
  Card,
  Col,
  createHoldToConfirm,
  Label,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import { router, useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, TextArea } from 'tamagui';

const screenGuard = createScreenGuard(ScreenCapture);

function HoldToRestore({
  disabled,
  busy,
  onConfirm,
}: {
  disabled: boolean;
  busy: boolean;
  onConfirm: () => void;
}) {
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
    if (disabled) {
      hold.cancel();
    }
  }, [disabled, hold]);

  return (
    <Col gap="$2">
      <ActionButton
        tone="danger"
        disabled={disabled}
        onPressIn={disabled ? undefined : hold.start}
        onPressOut={disabled ? undefined : hold.cancel}
      >
        <ActionButtonText tone="danger">
          {busy
            ? 'restoring keys…'
            : progress > 0 && progress < 1
              ? 'keep holding to overwrite…'
              : 'hold to restore & replace keys'}
        </ActionButtonText>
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

export default function RestoreScreen() {
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const backup = useBackupStatus(false);

  // Block screenshots and screen recordings for the entire lifetime of this screen.
  useEffect(() => {
    void screenGuard.acquire();
    return () => {
      setInput('');
      void screenGuard.release();
    };
  }, []);

  // Also clear any entered phrase on blur/navigation away.
  useFocusEffect(
    useCallback(() => {
      return () => {
        setInput('');
        setRestoreError(null);
      };
    }, [])
  );

  const wordCount = useMemo(() => countMnemonicWords(input), [input]);
  const validation = useMemo(() => validateRestorePhrase(input, validateMnemonic), [input]);

  const showChecksumError =
    wordCount > 0 &&
    !validation.ok &&
    (wordCount === 12 ||
      wordCount === 15 ||
      wordCount === 18 ||
      wordCount === 21 ||
      wordCount >= 24);

  const handleRestore = useCallback(async (): Promise<void> => {
    if (!validation.ok || busy) return;
    const phrase = validation.phrase;
    setBusy(true);
    setRestoreError(null);
    try {
      await restoreLocalWallet(phrase);
    } catch {
      setRestoreError(
        'Could not restore your recovery phrase into secure storage. Check the phrase and try again.'
      );
      setAttempt((current) => current + 1);
      setBusy(false);
      return;
    }

    setInput('');
    try {
      await backup.confirmVerified();
    } catch {
      // Wallet is already restored in secure storage; leave backup flag unverified so the user can retry later.
    }
    setBusy(false);
    router.replace('/(wallet)/balance');
  }, [validation, busy, backup]);

  return (
    <ScrollView
      flex={1}
      backgroundColor="$background"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        padding: 16,
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 24,
        gap: 16,
      }}
    >
      <Row justifyContent="space-between" gap="$2">
        <Value fontWeight="600">Restore recovery phrase</Value>
        {validation.ok ? (
          <Badge tone="success">{`${validation.wordCount} words`}</Badge>
        ) : (
          <Badge tone="warning">Self-custody</Badge>
        )}
      </Row>

      <Card title="Overwrite warning" borderColor="$warning">
        <Badge tone="warning">Replaces local keys</Badge>
        <Value fontSize="$3">
          Replacing your current Bitcoin, Stacks and Sui keys on this device. Make sure you backed
          up the current phrase first.
        </Value>
        <Value tone="muted" fontSize="$2">
          Ethereum and Solana keys are managed by your email sign-in and are not affected.
        </Value>
      </Card>

      {restoreError === null ? null : (
        <Card borderColor="$destructive" gap="$1">
          <Badge tone="danger">Restore failed</Badge>
          <Value tone="negative" fontSize="$2">
            {restoreError}
          </Value>
        </Card>
      )}

      <Card title="Recovery phrase">
        <Row justifyContent="space-between" gap="$2">
          <Label>12 or 24 words</Label>
          <Label>{`${wordCount} / 12 or 24 words`}</Label>
        </Row>

        <TextArea
          value={input}
          onChangeText={(text: string) => {
            setInput(text);
            if (restoreError !== null) setRestoreError(null);
          }}
          placeholder="Enter or paste your recovery phrase separated by spaces"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          numberOfLines={4}
          minHeight={112}
          backgroundColor="$card"
          borderColor={showChecksumError ? '$destructive' : validation.ok ? '$success' : '$input'}
          borderWidth={1}
          color="$foreground"
          fontFamily="$mono"
          fontSize="$3"
          padding="$3"
          textAlignVertical="top"
          disabled={busy}
        />

        {wordCount === 0 ? (
          <Value tone="muted" fontSize="$2">
            Words can be separated by spaces or line breaks. Extra spaces and capitalization are
            ignored.
          </Value>
        ) : validation.ok ? (
          <Value tone="positive" fontSize="$2">
            Valid {validation.wordCount}-word BIP-39 phrase. Hold below to replace local keys.
          </Value>
        ) : (
          <Value tone={showChecksumError ? 'negative' : 'muted'} fontSize="$2">
            {validation.error}
          </Value>
        )}

        <HoldToRestore
          key={attempt}
          disabled={!validation.ok || busy}
          busy={busy}
          onConfirm={() => void handleRestore()}
        />
      </Card>

      <Button
        variant="ghost"
        disabled={busy}
        onPress={() => {
          setInput('');
          router.back();
        }}
      >
        Cancel
      </Button>
    </ScrollView>
  );
}
