import { readPrivyConfig } from '@/lib/privy-config';
import { useWalletState } from '@/lib/use-wallet-state';
import { useLoginWithEmail } from '@privy-io/expo';
import { Badge, Button, Card, Col, Field, Value } from '@stackr/wallet-ui';
import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spinner, YStack } from 'tamagui';

function CenteredScreen({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <YStack
      flex={1}
      backgroundColor="$background"
      justifyContent="center"
      padding="$6"
      paddingTop={insets.top + 24}
      paddingBottom={insets.bottom + 24}
      gap="$4"
    >
      {children}
    </YStack>
  );
}

function UnconfiguredNotice() {
  return (
    <CenteredScreen>
      <Card title="Stackr Wallet">
        <Badge tone="warning">Setup required</Badge>
        <Value tone="muted" fontSize="$3">
          Privy is not configured for this build. Create an app in the Privy dashboard, then set
          EXPO_PUBLIC_PRIVY_APP_ID and EXPO_PUBLIC_PRIVY_CLIENT_ID and rebuild.
        </Value>
      </Card>
    </CenteredScreen>
  );
}

function EmailLogin() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { sendCode, loginWithCode } = useLoginWithEmail();

  async function submitEmail() {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await sendCode({ email: email.trim() });
      setStage('code');
    } catch {
      setError('Could not send the code — check the address and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitCode() {
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await loginWithCode({ code: code.trim(), email: email.trim() });
    } catch {
      setError('That code did not match — try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <CenteredScreen>
      <Col gap="$2">
        <Badge tone="info">Multi-chain signer</Badge>
        <Value emphasis>Stackr Wallet</Value>
        <Value tone="muted" fontSize="$3">
          One signer for BTC, ETH, SOL, STX and SUI. Sign in to create your wallet.
        </Value>
      </Col>

      {stage === 'email' ? (
        <Col gap="$3">
          <Field
            testID="login-email"
            label="Email address"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            required
            disabled={submitting}
            error={error ?? undefined}
          />
          <Button
            testID="login-continue"
            variant="primary"
            disabled={submitting || email.trim().length === 0}
            onPress={() => void submitEmail()}
          >
            {submitting ? 'Sending code…' : 'Continue with email'}
          </Button>
        </Col>
      ) : (
        <Col gap="$3">
          <Field
            testID="login-code"
            label="Verification code"
            hint={`Enter the 6-digit code sent to ${email.trim()}`}
            value={code}
            onChangeText={setCode}
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            required
            disabled={submitting}
            error={error ?? undefined}
          />
          <Button
            testID="login-submit"
            variant="primary"
            disabled={submitting || code.trim().length !== 6}
            onPress={() => void submitCode()}
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </Button>
          <Button
            variant="ghost"
            disabled={submitting}
            onPress={() => {
              setError(null);
              setStage('email');
            }}
          >
            Use a different email
          </Button>
        </Col>
      )}
    </CenteredScreen>
  );
}

function PreparingWallets() {
  const { onboarding, createEthereumWallet, createSolanaWallet } = useWalletState();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        if (onboarding.nextAction === 'create-ethereum') await createEthereumWallet();
        if (onboarding.nextAction === 'create-solana') await createSolanaWallet();
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    if (onboarding.nextAction !== 'none') void run();
    return () => {
      cancelled = true;
    };
  }, [onboarding.nextAction, createEthereumWallet, createSolanaWallet]);

  return (
    <CenteredScreen>
      <Spinner size="large" color="$primary" />
      <Value tone="muted" fontSize="$3" textAlign="center">
        {failed
          ? 'Wallet setup hit a snag — it will retry automatically.'
          : 'Creating your wallet…'}
      </Value>
    </CenteredScreen>
  );
}

function Gate() {
  const { onboarding } = useWalletState();

  switch (onboarding.phase) {
    case 'booting':
      return (
        <CenteredScreen>
          <Spinner size="large" color="$primary" />
        </CenteredScreen>
      );
    case 'signed-out':
      return <EmailLogin />;
    case 'preparing-wallets':
      return <PreparingWallets />;
    case 'ready':
      return <Redirect href="/(wallet)/balance" />;
    default:
      return <UnconfiguredNotice />;
  }
}

export default function Index() {
  // The Privy hooks in Gate require the provider, which mounts only when
  // configured — so the unconfigured branch must render before touching them.
  if (readPrivyConfig() === null) return <UnconfiguredNotice />;
  return <Gate />;
}
