import { useWalletState } from '@/lib/use-wallet-state';
import { useWatchedWallets } from '@/lib/watch-singleton';
import { isOwnedAddress } from '@/lib/watch-store';
import { chainMeta, type Chain } from '@stackr/models';
import {
  Badge,
  Button,
  Card,
  ChainBadge,
  Col,
  Field,
  MonoValue,
  Row,
  Value,
} from '@stackr/wallet-ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from 'tamagui';

const CHAINS: readonly Chain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];

export default function WatchScreen() {
  const insets = useSafeAreaInsets();
  const { watchedWallets, addWatchedWallet, removeWatchedWallet } = useWatchedWallets();
  const { accountsView } = useWalletState();

  const [chain, setChain] = useState<Chain>('btc');
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(): Promise<void> {
    if (busy) return;
    const owned = accountsView.accounts.map((account) => account.wallet);
    if (isOwnedAddress(owned, chain, address)) {
      setError('This address is already in your wallet.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await addWatchedWallet({ chain, address, label });
      setAddress('');
      setLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add watch address.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView flex={1} backgroundColor="background" keyboardShouldPersistTaps="handled">
      <Col padding="4" paddingTop={insets.top + 16} paddingBottom={insets.bottom + 24} gap="4">
        <Row justifyContent="space-between" gap="2">
          <Value emphasis>Watch-only portfolio</Value>
          <Button variant="ghost" size="sm" onPress={() => router.back()}>
            Done
          </Button>
        </Row>

        <Card title="Track an external address">
          <Value tone="muted" fontSize="2">
            Track cold storage or external wallets alongside your self-custody accounts. Watch-only
            addresses never require a private key.
          </Value>

          <Row gap="2" flexWrap="wrap">
            {CHAINS.map((c) => (
              <Button
                key={c}
                size="sm"
                variant={chain === c ? 'primary' : 'secondary'}
                onPress={() => {
                  setChain(c);
                  setError(null);
                }}
              >
                {chainMeta[c].symbol}
              </Button>
            ))}
          </Row>

          <Field
            label={`${chainMeta[chain].name} address`}
            value={address}
            onChangeText={(value: string) => setAddress(value)}
            placeholder={
              chain === 'btc'
                ? 'bc1q… or bc1p…'
                : chain === 'stx'
                  ? 'SP…'
                  : chain === 'eth' || chain === 'sui'
                    ? '0x…'
                    : 'Solana base58 address'
            }
            autoCapitalize="none"
            autoCorrect={false}
            required
            disabled={busy}
            error={error ?? undefined}
          />

          <Field
            label="Label (optional)"
            value={label}
            onChangeText={(value: string) => setLabel(value)}
            placeholder="e.g. Cold Storage, Hardware Vault"
            disabled={busy}
          />

          <Button
            variant="primary"
            disabled={busy || address.trim().length === 0}
            onPress={() => void handleAdd()}
          >
            {busy ? 'Adding…' : 'Add watch-only address'}
          </Button>
        </Card>

        <Card title={`Watched addresses (${watchedWallets.length})`}>
          {watchedWallets.length === 0 ? (
            <Value tone="muted" fontSize="2">
              No watch-only addresses yet.
            </Value>
          ) : (
            <Col gap="3">
              {watchedWallets.map((w) => (
                <Row
                  key={w.id}
                  justifyContent="space-between"
                  gap="2"
                  borderBottomWidth={1}
                  borderBottomColor="border"
                  paddingBottom="2"
                >
                  <Col gap="1" flexShrink={1}>
                    <Row gap="2">
                      <ChainBadge chain={w.chain} />
                      <Badge tone="neutral">{w.label}</Badge>
                    </Row>
                    <MonoValue value={w.address} head={10} tail={6} />
                  </Col>
                  <Button variant="danger" size="sm" onPress={() => void removeWatchedWallet(w.id)}>
                    Remove
                  </Button>
                </Row>
              ))}
            </Col>
          )}
        </Card>
      </Col>
    </ScrollView>
  );
}
