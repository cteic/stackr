import { RestoreFormView } from '@/components/restore-form-view';
import { validateMnemonic } from '@/lib/contracts/signer';
import { authenticateForReveal } from '@/lib/device-auth';
import { getSigner, restoreLocalWallet } from '@/lib/local-wallet-singleton';
import { countMnemonicWords, validateRestorePhrase } from '@/lib/restore-flow';
import { restoreNeedsLossAck, runGatedRestore } from '@/lib/restore-gate';
import { createScreenGuard } from '@/lib/screen-guard';
import { useBackupStatus } from '@/lib/use-backup-status';
import { createHoldToConfirm } from '@stackr/wallet-ui/hold-to-confirm';
import * as LocalAuthentication from 'expo-local-authentication';
import { router, useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const screenGuard = createScreenGuard(ScreenCapture);

export default function RestoreScreen() {
  const insets = useSafeAreaInsets();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
  const [inputReady, setInputReady] = useState(false);
  const [guardWarning, setGuardWarning] = useState<string | null>(null);
  // Assume a phrase is stored until the keystore says otherwise.
  const [replacesWallet, setReplacesWallet] = useState(true);
  const [lossAcknowledged, setLossAcknowledged] = useState(false);
  const [deviceAckNeeded, setDeviceAckNeeded] = useState(false);
  const backup = useBackupStatus(false);
  const requiresLossAck = restoreNeedsLossAck({
    replacesWallet,
    backupVerified: backup.verified,
  });

  // Block screenshots and screen recordings for the entire lifetime of this
  // screen. The phrase box stays disabled until the block is on.
  useEffect(() => {
    let active = true;
    screenGuard
      .acquire()
      .catch(() => {
        if (active) {
          setGuardWarning(
            'This device did not let Stackr block screenshots. Make sure nobody can see or record your screen.'
          );
        }
      })
      .finally(() => {
        if (active) setInputReady(true);
      });
    return () => {
      active = false;
      setInput('');
      void screenGuard.release();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void getSigner()
      .isInitialized()
      .then((initialized) => {
        if (active) setReplacesWallet(initialized);
      })
      .catch(() => undefined);
    return () => {
      active = false;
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

  const runRestore = useCallback(
    async (deviceUnprotectedAcknowledged: boolean): Promise<void> => {
      if (!validation.ok || busy) return;
      const phrase = validation.phrase;
      setBusy(true);
      setRestoreError(null);
      setDeviceAckNeeded(false);
      const result = await runGatedRestore({
        phrase,
        replacesWallet,
        backupVerified: backup.verified,
        lossAcknowledged,
        deviceUnprotectedAcknowledged,
        authenticate: () =>
          authenticateForReveal(
            LocalAuthentication,
            Platform.OS,
            'Confirm it is you to replace your keys'
          ),
        restore: restoreLocalWallet,
      });
      if (result.status !== 'restored') {
        if (result.status === 'needs-device-ack') setDeviceAckNeeded(true);
        if (result.status === 'needs-loss-ack') {
          setRestoreError('Confirm that you will lose the current wallet first.');
        }
        if (result.status === 'auth-failed') {
          setRestoreError('Not confirmed. Your current keys are unchanged.');
        }
        if (result.status === 'restore-failed') {
          setRestoreError(
            'Could not restore your recovery phrase into secure storage. Check the phrase and try again.'
          );
        }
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
    },
    [validation, busy, backup, replacesWallet, lossAcknowledged]
  );

  const onConfirmRef = useRef<() => void>(() => {});
  onConfirmRef.current = () => {
    void runRestore(false);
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

  const holdBlocked = !validation.ok || busy || (requiresLossAck && !lossAcknowledged);
  useEffect(() => {
    if (holdBlocked) {
      hold.cancel();
    }
  }, [holdBlocked, hold]);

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
      inputReady={inputReady}
      guardWarning={guardWarning}
      requiresLossAck={requiresLossAck}
      lossAcknowledged={lossAcknowledged}
      onToggleLossAck={() => setLossAcknowledged((current) => !current)}
      deviceAckNeeded={deviceAckNeeded}
      onAcknowledgeDevice={() => void runRestore(true)}
      onDismissDeviceAck={() => setDeviceAckNeeded(false)}
    />
  );
}
