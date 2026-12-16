import { bootstrapLocalWallet } from '@/lib/local-wallet-singleton';
import { readPrivyConfig } from '@/lib/privy-config';
import { useWalletState } from '@/lib/use-wallet-state';
import { useLoginWithEmail } from '@privy-io/expo';
import { Badge, Button, Card, Col, Field, Value } from '@stackr/wallet-ui';
import { Link, Redirect } from 'expo-router';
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

function LocalWelcome() {
  const [creating, setCreating] = useState(false);

  async function handleCreate() {
    if (creating) return;
    setCreating(true);
    try {
      await bootstrapLocalWallet();
    } finally {
      setCreating(false);
    }
  }

  return (
    <CenteredScreen>
      <Col gap="$2">
        <Badge tone="success">Self-custody · Local BIP-39</Badge>
        <Value emphasis>Stackr Wallet</Value>
        <Value tone="muted" fontSize="$3">
          One recovery phrase for Bitcoin, Stacks, Ethereum, Solana and Sui. Keys are generated on
          your phone and never leave it.
        </Value>
      </Col>

      <Card title="Get started">
        <Button
          testID="local-create-wallet"
          variant="primary"
          disabled={creating}
          onPress={() => void handleCreate()}
        >
          {creating ? 'Creating wallet…' : 'Create new wallet'}
        </Button>
        <Link href="/restore" asChild>
          <Button testID="local-restore-wallet" variant="secondary" disabled={creating}>
            Restore existing phrase
          </Button>
        </Link>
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

  const { enterLocalMode } = useWalletState();

  async function startLocalWallet() {
    if (submitting) return;
    setSubmitting(true);
    try {
      await enterLocalMode();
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
          One signer for BTC, STX, ETH, SOL and SUI. Start immediately with local keys or sign in
          with email.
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
          <Button
            testID="local-create-wallet"
            variant="secondary"
            disabled={submitting}
            onPress={() => void startLocalWallet()}
          >
            Create local wallet (no email)
          </Button>
          <Link href="/restore" asChild>
            <Button testID="local-restore-wallet" variant="ghost" disabled={submitting}>
              Restore recovery phrase
            </Button>
          </Link>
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
  const hasPrivy = readPrivyConfig() !== null;

  switch (onboarding.phase) {
    case 'booting':
      return (
        <CenteredScreen>
          <Spinner size="large" color="$primary" />
        </CenteredScreen>
      );
    case 'signed-out':
      return hasPrivy ? <EmailLogin /> : <LocalWelcome />;
    case 'preparing-wallets':
      return <PreparingWallets />;
    case 'ready':
      return <Redirect href="/(wallet)/balance" />;
    default:
      return <LocalWelcome />;
  }
}

export default function Index() {
  return <Gate />;
}
