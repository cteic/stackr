import {
  backupFlowReducer,
  checkQuizAnswers,
  isPhraseVisible,
  pickQuizIndexes,
} from '@/lib/backup-flow';
import { authenticateForReveal } from '@/lib/device-auth';
import { getSigner } from '@/lib/local-wallet-singleton';
import { buildShareMessage, createExpiringClipboard } from '@/lib/phrase-export';
import { createScreenGuard } from '@/lib/screen-guard';
import { useBackupStatus } from '@/lib/use-backup-status';
import {
  ActionButton,
  ActionButtonText,
  Badge,
  Button,
  Card,
  Col,
  Field,
  Label,
  Panel,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import { createHoldToConfirm } from '@stackr/wallet-ui/hold-to-confirm';
import * as Clipboard from 'expo-clipboard';
import * as LocalAuthentication from 'expo-local-authentication';
import { Link, useFocusEffect } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView, XStack } from 'tamagui';

const screenGuard = createScreenGuard(ScreenCapture);
const expiringClipboard = createExpiringClipboard(Clipboard, (fn, ms) => {
  const handle = setTimeout(fn, ms);
  return () => clearTimeout(handle);
});

function HoldToReveal({ onReveal }: { onReveal: () => void }) {
  const [progress, setProgress] = useState(0);
  const hold = useMemo(
    () => createHoldToConfirm({ holdMs: 1200, onConfirm: onReveal, onProgress: setProgress }),
    [onReveal]
  );
  useEffect(() => hold.dispose, [hold]);

  return (
    <Card title="Reveal recovery phrase">
      <Value fontSize="3">Make sure nobody can see your screen.</Value>
      <ActionButton tone="primary" onPressIn={hold.start} onPressOut={hold.cancel}>
        <ActionButtonText tone="primary">
          {progress > 0 && progress < 1 ? 'Keep holding…' : 'Hold to reveal'}
        </ActionButtonText>
      </ActionButton>
      <View style={{ height: 2, backgroundColor: terminalDark.muted }}>
        <View
          style={{
            height: 2,
            width: `${Math.round(progress * 100)}%`,
            backgroundColor: terminalDark.primary,
          }}
        />
      </View>
    </Card>
  );
}

export default function BackupScreen() {
  const insets = useSafeAreaInsets();
  const [stage, dispatch] = useReducer(backupFlowReducer, 'intro');
  const [words, setWords] = useState<string[]>([]);
  const [quizIndexes, setQuizIndexes] = useState<[number, number]>([0, 1]);
  const [quizAnswers, setQuizAnswers] = useState<[string, string]>(['', '']);
  const [quizError, setQuizError] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const backup = useBackupStatus(false);
  const { refresh: refreshBackup } = backup;

  const phraseVisible = isPhraseVisible(stage);

  // Screenshot/recording block strictly while words are on screen; the words
  // themselves live only in this component's state and are dropped on exit.
  useEffect(() => {
    if (phraseVisible) {
      void screenGuard.acquire();
      return () => {
        void screenGuard.release();
      };
    }
    return undefined;
  }, [phraseVisible]);

  const leave = useCallback(() => {
    setWords([]);
    setQuizAnswers(['', '']);
    setQuizError(false);
    setRevealError(null);
    setCopied(false);
    void expiringClipboard.clearNow();
    dispatch({ type: 'exit' });
  }, []);

  // Leaving the tab abandons the ceremony and clears everything.
  useFocusEffect(
    useCallback(() => {
      void refreshBackup();
      return leave;
    }, [refreshBackup, leave])
  );

  async function begin(): Promise<void> {
    setRevealError(null);
    dispatch({ type: 'begin' });
    const result = await authenticateForReveal(LocalAuthentication, Platform.OS);
    if (result === 'passed') dispatch({ type: 'auth-passed' });
    else if (result === 'unavailable') dispatch({ type: 'auth-unavailable' });
    else dispatch({ type: 'auth-failed' });
  }

  const reveal = useCallback((): void => {
    setRevealError(null);
    void getSigner()
      .revealMnemonic()
      .then((mnemonic) => {
        setWords(mnemonic.split(' '));
        dispatch({ type: 'hold-confirmed' });
      })
      .catch(() => {
        setRevealError('Could not read the recovery phrase from secure storage.');
        dispatch({ type: 'exit' });
      });
  }, []);

  function startQuiz(): void {
    setQuizIndexes(pickQuizIndexes(words.length, Math.random));
    setQuizAnswers(['', '']);
    setQuizError(false);
    dispatch({ type: 'start-quiz' });
  }

  async function submitQuiz(): Promise<void> {
    if (checkQuizAnswers(words, quizIndexes, quizAnswers)) {
      await backup.confirmVerified();
      dispatch({ type: 'quiz-passed' });
    } else {
      setQuizError(true);
      dispatch({ type: 'quiz-failed' });
    }
  }

  const phrase = useMemo(() => words.join(' '), [words]);

  return (
    <ScrollView flex={1} backgroundColor="background">
      <Col padding="4" paddingTop={insets.top + 16} paddingBottom={insets.bottom + 24} gap="4">
        <Row justifyContent="space-between">
          <Value fontWeight="600">Backup & keys</Value>
          {backup.verified ? (
            <Badge tone="success">Verified</Badge>
          ) : (
            <Badge tone="warning">Unverified</Badge>
          )}
        </Row>

        {revealError === null ? null : (
          <Card borderColor="destructive" gap="1">
            <Badge tone="danger">Reveal failed</Badge>
            <Value tone="negative" fontSize="2">
              {revealError}
            </Value>
          </Card>
        )}

        {stage === 'intro' ? (
          <Col gap="3">
            <Card title="Bitcoin, Stacks & Sui phrase">
              <Value fontSize="3">
                Your recovery phrase is the only backup for Bitcoin, Stacks and Sui. Anyone who has
                it controls those funds; Stackr can never recover it for you, and will never ask for
                it.
              </Value>
              <Value tone="muted" fontSize="2">
                Ethereum and Solana are held by your email sign-in and recover through it: the
                phrase below does not affect them.
              </Value>
              {backup.verified ? (
                <Value tone="positive" fontSize="2">
                  Backup verified on this device. You can view it again anytime.
                </Value>
              ) : null}
              <Button variant="primary" onPress={() => void begin()}>
                Show recovery phrase
              </Button>
            </Card>

            <Card title="Import / restore recovery phrase">
              <Value tone="muted" fontSize="2">
                Already have a 12- or 24-word recovery phrase? Restore it onto this device to
                replace your current Bitcoin, Stacks and Sui keys.
              </Value>
              <Link href="/restore" asChild>
                <Button variant="secondary">Import / restore recovery phrase</Button>
              </Link>
            </Card>

            <Card title="Ethereum & Solana keys">
              <Value tone="muted" fontSize="2">
                Those keys are managed by Privy and recover via your email. Key export from the app
                is coming; until then it is available from Privy directly.
              </Value>
            </Card>
          </Col>
        ) : null}

        {stage === 'authenticating' ? (
          <Card>
            <Value tone="muted" fontSize="3">
              Confirm it is you…
            </Value>
          </Card>
        ) : null}

        {stage === 'unprotected-warning' ? (
          <Card title="No device lock detected" borderColor="warning">
            <Badge tone="warning">Device unprotected</Badge>
            <Value fontSize="3">
              This device has no passcode or biometrics. Anyone holding it could open this screen:
              consider enabling a device lock first.
            </Value>
            <Button variant="primary" onPress={() => dispatch({ type: 'acknowledge-unprotected' })}>
              I understand, continue
            </Button>
            <Button variant="ghost" onPress={leave}>
              Cancel
            </Button>
          </Card>
        ) : null}

        {stage === 'hold' ? <HoldToReveal onReveal={reveal} /> : null}

        {stage === 'revealed' || stage === 'quiz' ? (
          <Col gap="3">
            <XStack flexWrap="wrap" gap="2">
              {words.map((word, index) => (
                <Panel
                  key={`${index}-${word}`}
                  flexDirection="row"
                  alignItems="center"
                  paddingHorizontal="3"
                  paddingVertical="2"
                  gap="2"
                >
                  <Label>{String(index + 1)}</Label>
                  <Value fontSize="3">{word}</Value>
                </Panel>
              ))}
            </XStack>

            {stage === 'revealed' ? (
              <Col gap="2">
                <Button variant="primary" onPress={startQuiz}>
                  I wrote it down, verify
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    void Share.share({ message: buildShareMessage(phrase) });
                  }}
                >
                  Save to password manager…
                </Button>
                <Button
                  variant="ghost"
                  onPress={() => {
                    void expiringClipboard.copy(phrase).then(() => setCopied(true));
                  }}
                >
                  {copied ? 'Copied, clears in 60s' : 'Copy (auto-clears in 60s)'}
                </Button>
                <Value tone="muted" fontSize="2">
                  A phrase in a password manager is recoverable, but only as safe as that manager.
                  Ethereum and Solana are unaffected either way.
                </Value>
              </Col>
            ) : (
              <Card title="Verify your backup">
                <Value fontSize="3">
                  Enter word #{quizIndexes[0] + 1} and word #{quizIndexes[1] + 1} to confirm your
                  backup.
                </Value>
                <Field
                  label={`Word #${quizIndexes[0] + 1}`}
                  value={quizAnswers[0]}
                  onChangeText={(value: string) => setQuizAnswers([value, quizAnswers[1]])}
                  placeholder={`Word #${quizIndexes[0] + 1}`}
                  autoCapitalize="none"
                  autoCorrect={false}
                  required
                />
                <Field
                  label={`Word #${quizIndexes[1] + 1}`}
                  value={quizAnswers[1]}
                  onChangeText={(value: string) => setQuizAnswers([quizAnswers[0], value])}
                  placeholder={`Word #${quizIndexes[1] + 1}`}
                  autoCapitalize="none"
                  autoCorrect={false}
                  required
                  error={
                    quizError
                      ? 'Those words do not match. Check your backup and try again.'
                      : undefined
                  }
                />
                <Button variant="primary" onPress={() => void submitQuiz()}>
                  Verify backup
                </Button>
              </Card>
            )}
          </Col>
        ) : null}

        {stage === 'verified' ? (
          <Card title="Backup complete" borderColor="success">
            <Badge tone="success">Verified</Badge>
            <Value fontSize="3">
              Backup verified. Your Bitcoin, Stacks and Sui keys are now recoverable from your
              phrase.
            </Value>
            <Button variant="ghost" onPress={leave}>
              Done
            </Button>
          </Card>
        ) : null}
      </Col>
    </ScrollView>
  );
}
