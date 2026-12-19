import { RestoreFormView } from '@/components/restore-form-view';
import { validateMnemonic } from '@/lib/contracts/signer';
import { restoreLocalWallet } from '@/lib/local-wallet-singleton';
import { countMnemonicWords, validateRestorePhrase } from '@/lib/restore-flow';
import { createScreenGuard } from '@/lib/screen-guard';
import { useBackupStatus } from '@/lib/use-backup-status';
import { createHoldToConfirm } from '@stackr/wallet-ui/hold-to-confirm';
import { router, useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const screenGuard = createScreenGuard(ScreenCapture);

export default function RestoreScreen() {
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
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
      setHoldProgress(0);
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

  const onConfirmRef = useRef<() => void>(() => {});
  onConfirmRef.current = () => {
    void handleRestore();
  };

  const hold = useMemo(
    () =>
      createHoldToConfirm({
        holdMs: 1200,
        onConfirm: () => onConfirmRef.current(),
        onProgress: setHoldProgress,
      }),
    []
  );

  useEffect(() => hold.dispose, [hold]);

  useEffect(() => {
    if (!validation.ok || busy) {
      hold.cancel();
    }
  }, [validation.ok, busy, hold]);

  return (
    <RestoreFormView
      input={input}
      wordCount={wordCount}
      validation={validation}
      showChecksumError={showChecksumError}
      restoreError={restoreError}
      busy={busy}
      holdProgress={holdProgress}
      topInset={insets.top}
      bottomInset={insets.bottom}
      onChangeInput={(text) => {
        setInput(text);
        if (restoreError !== null) setRestoreError(null);
      }}
      onHoldStart={hold.start}
      onHoldCancel={hold.cancel}
      onCancel={() => {
        setInput('');
        router.back();
      }}
    />
  );
}
