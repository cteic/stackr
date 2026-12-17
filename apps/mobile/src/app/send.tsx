import { authenticateForReveal } from '@/lib/device-auth';
import { getSigner } from '@/lib/local-wallet-singleton';
import {
  BroadcastUncertainError,
  executeBtcSend,
  executeEthSend,
  executeProtectedCoinTransfer,
  executeSolSend,
  executeStxSend,
  executeSuiSend,
  inspectBtcCoins,
  isSendChain,
  SEND_CHAINS,
  validateSendInput,
  type FeeTier,
  type SendChain,
  type SendTxOutcome,
} from '@/lib/send-flow';
import { useUnprotectedBtcAssets } from '@/lib/unprotected-assets-singleton';
import { chainMeta, validateAddress } from '@stackr/models';
import type { ClassifiedBtcUtxos, ProtectedBtcCoin } from '@stackr/services';
import {
  ActionButton,
  ActionButtonText,
  Badge,
  Button,
  Card,
  ChainBadge,
  Col,
  CopyButton,
  createHoldToConfirm,
  Field,
  Label,
  MonoValue,
  Row,
  terminalDark,
  Value,
} from '@stackr/wallet-ui';
import * as Clipboard from 'expo-clipboard';
import * as LocalAuthentication from 'expo-local-authentication';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from 'tamagui';

const FEE_TIERS: readonly FeeTier[] = ['slow', 'medium', 'fast'];

function recipientPlaceholder(chain: SendChain): string {
  switch (chain) {
    case 'btc':
      return 'bc1p… or bc1q…';
    case 'stx':
      return 'SP…';
    case 'eth':
      return '0x… (40 hex chars)';
    case 'sol':
      return 'Base58 Solana address';
    case 'sui':
      return '0x… (64 hex chars)';
  }
}

function amountPlaceholder(chain: SendChain): string {
  switch (chain) {
    case 'btc':
      return '0.001';
    case 'stx':
      return '10';
    case 'eth':
      return '0.05';
    case 'sol':
      return '0.5';
    case 'sui':
      return '5';
  }
}

function chainFeeSummary(chain: SendChain): string | null {
  switch (chain) {
    case 'eth':
      return 'Network fee uses live EIP-1559 base fee + priority tip (21,000 gas).';
    case 'sol':
      return 'Standard Solana base fee: 0.000005 SOL (5,000 lamports).';
    case 'sui':
      return 'Sui gas is estimated from the live reference gas price before signing.';
    case 'btc':
    case 'stx':
      return null;
  }
}

function HoldToSend({
  disabled,
  busy,
  symbol,
  onConfirm,
}: {
  disabled: boolean;
  busy: boolean;
  symbol: string;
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
    if (disabled) hold.cancel();
  }, [disabled, hold]);

  return (
    <Col gap="$2">
      <ActionButton
        tone="primary"
        disabled={disabled}
        onPressIn={disabled ? undefined : hold.start}
        onPressOut={disabled ? undefined : hold.cancel}
      >
        <ActionButtonText tone="primary">
          {busy
            ? `Broadcasting ${symbol}…`
            : progress > 0 && progress < 1
              ? 'Keep holding to send…'
              : `Hold to sign & send ${symbol}`}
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
    </Col>
  );
}

export default function SendScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ chain?: string }>();
  const initialChain: SendChain = isSendChain(params.chain) ? params.chain : 'btc';

  const [chain, setChain] = useState<SendChain>(initialChain);
  const [recipient, setRecipient] = useState('');
  const [amountText, setAmountText] = useState('');
  const [memo, setMemo] = useState('');
  const [feeTier, setFeeTier] = useState<FeeTier>('medium');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [broadcastUncertain, setBroadcastUncertain] = useState(false);
  const [outcome, setOutcome] = useState<SendTxOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [btcCoins, setBtcCoins] = useState<ClassifiedBtcUtxos | null>(null);
  const [btcCoinsLoading, setBtcCoinsLoading] = useState(false);
  const [movingCoin, setMovingCoin] = useState<ProtectedBtcCoin | null>(null);
  const [moveRecipient, setMoveRecipient] = useState('');
  const { unprotectedAssetIds, unprotectAssets } = useUnprotectedBtcAssets();

  useEffect(() => {
    if (chain !== 'btc') return;
    let active = true;
    setBtcCoinsLoading(true);
    void getSigner()
      .getAccount('btc', 0)
      .then((acct) => inspectBtcCoins({ address: acct.address, unprotectedAssetIds }))
      .then((classified) => {
        if (active) setBtcCoins(classified);
      })
      .catch(() => {
        if (active) {
          setBtcCoins({
            verificationStatus: 'failed',
            verificationReason: 'Could not read UTXOs or verify Ordinals/Runes status.',
            cardinal: [],
            spendable: [],
            protected: [],
          });
        }
      })
      .finally(() => {
        if (active) setBtcCoinsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [chain, unprotectedAssetIds, outcome]);

  const meta = chainMeta[chain];
  const validation = useMemo(
    () => validateSendInput({ chain, recipient, amountText }),
    [chain, recipient, amountText]
  );

  const copyTxid = useCallback(async (txid: string) => {
    await Clipboard.setStringAsync(txid);
  }, []);

  const handleSend = useCallback(async (): Promise<void> => {
    if (!validation.ok || busy || broadcastUncertain) return;
    setBusy(true);
    setError(null);
    try {
      // Re-authenticate with biometrics/passcode; fail closed if unavailable.
      const auth = await authenticateForReveal(LocalAuthentication, Platform.OS);
      if (auth !== 'passed') {
        setError(
          auth === 'unavailable'
            ? 'Device passcode or biometric lock is required to sign transactions.'
            : 'Authentication cancelled. Nothing was signed or broadcast.'
        );
        setAttempt((n) => n + 1);
        return;
      }

      const signer = getSigner();
      let result: SendTxOutcome;
      switch (chain) {
        case 'btc':
          result = await executeBtcSend({
            signer,
            recipient: validation.recipient,
            amountSats: validation.baseUnits,
            feeTier,
            unprotectedAssetIds,
          });
          break;
        case 'stx':
          result = await executeStxSend({
            signer,
            recipient: validation.recipient,
            amountMicroStx: validation.baseUnits,
            memo: memo.trim() === '' ? undefined : memo.trim(),
          });
          break;
        case 'eth':
          result = await executeEthSend({
            signer,
            recipient: validation.recipient,
            amountWei: validation.baseUnits,
          });
          break;
        case 'sol':
          result = await executeSolSend({
            signer,
            recipient: validation.recipient,
            amountLamports: validation.baseUnits,
          });
          break;
        case 'sui':
          result = await executeSuiSend({
            signer,
            recipient: validation.recipient,
            amountMist: validation.baseUnits,
          });
          break;
      }

      setOutcome(result);
    } catch (err) {
      if (err instanceof BroadcastUncertainError) {
        setBroadcastUncertain(true);
      }
      setError(err instanceof Error ? err.message : 'Transaction signing or broadcast failed.');
      setAttempt((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }, [validation, busy, broadcastUncertain, chain, feeTier, memo, unprotectedAssetIds]);

  const handleMoveProtectedCoin = useCallback(async (): Promise<void> => {
    if (movingCoin === null || busy || broadcastUncertain) return;
    const recipientCheck = validateAddress('btc', moveRecipient.trim());
    if (!recipientCheck.valid) {
      setError(recipientCheck.error ?? 'Enter a valid destination BTC address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const auth = await authenticateForReveal(LocalAuthentication, Platform.OS);
      if (auth !== 'passed') {
        setError(
          auth === 'unavailable'
            ? 'Device passcode or biometric lock is required to sign transactions.'
            : 'Authentication cancelled. Nothing was signed or broadcast.'
        );
        return;
      }
      const result = await executeProtectedCoinTransfer({
        signer: getSigner(),
        protectedCoin: movingCoin.utxo,
        recipient: moveRecipient.trim(),
        feeTier,
        unprotectedAssetIds,
      });
      setMovingCoin(null);
      setMoveRecipient('');
      setOutcome(result);
    } catch (err) {
      if (err instanceof BroadcastUncertainError) {
        setBroadcastUncertain(true);
      }
      setError(err instanceof Error ? err.message : 'Protected coin transfer failed.');
    } finally {
      setBusy(false);
    }
  }, [movingCoin, moveRecipient, busy, broadcastUncertain, feeTier, unprotectedAssetIds]);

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
        <Value emphasis>Send</Value>
        <ChainBadge chain={chain} />
      </Row>

      <Row gap="$2" flexWrap="wrap">
        {SEND_CHAINS.map((option) => (
          <Button
            key={option}
            size="sm"
            flexGrow={1}
            variant={chain === option ? 'primary' : 'secondary'}
            disabled={busy || broadcastUncertain}
            onPress={() => {
              setChain(option);
              setError(null);
              setOutcome(null);
            }}
          >
            {chainMeta[option].symbol}
          </Button>
        ))}
      </Row>

      {outcome !== null ? (
        <Card title="Transaction broadcast" borderColor="$success">
          <Badge tone="success">Submitted to network</Badge>
          <Col gap="$1">
            <Label>Transaction ID</Label>
            <MonoValue value={outcome.txid} head={12} tail={10} />
          </Col>
          <Col gap="$1">
            <Label>Network fee</Label>
            <Value fontSize="$3">{outcome.feeDisplay}</Value>
          </Col>
          <Row justifyContent="space-between" gap="$2">
            <CopyButton value={outcome.txid} label="Copy txid" copy={copyTxid} />
            <Button variant="primary" size="sm" onPress={() => router.back()}>
              Done
            </Button>
          </Row>
        </Card>
      ) : (
        <>
          {error === null ? null : (
            <Card borderColor={broadcastUncertain ? '$warning' : '$destructive'} gap="$2">
              <Badge tone={broadcastUncertain ? 'warning' : 'danger'}>
                {broadcastUncertain ? 'Check activity before retrying' : 'Send failed'}
              </Badge>
              <Value tone={broadcastUncertain ? 'warning' : 'negative'} fontSize="$2">
                {error}
              </Value>
              {broadcastUncertain ? (
                <Row gap="$2">
                  <Button variant="primary" size="sm" onPress={() => router.back()}>
                    Check activity
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => {
                      setBroadcastUncertain(false);
                      setError(null);
                    }}
                  >
                    Unlock retry
                  </Button>
                </Row>
              ) : null}
            </Card>
          )}

          <Card title={`Send ${meta.name}`}>
            <Field
              label="Recipient address"
              value={recipient}
              onChangeText={(value: string) => setRecipient(value)}
              placeholder={recipientPlaceholder(chain)}
              autoCapitalize="none"
              autoCorrect={false}
              required
              disabled={busy}
            />

            <Field
              label={`Amount (${meta.symbol})`}
              value={amountText}
              onChangeText={(value: string) => setAmountText(value)}
              placeholder={amountPlaceholder(chain)}
              keyboardType="decimal-pad"
              required
              disabled={busy}
            />

            {chain === 'btc' ? (
              <Col gap="$1">
                <Label>Fee speed</Label>
                <Row gap="$2">
                  {FEE_TIERS.map((tier) => (
                    <Button
                      key={tier}
                      size="sm"
                      flexGrow={1}
                      variant={feeTier === tier ? 'primary' : 'secondary'}
                      onPress={() => setFeeTier(tier)}
                    >
                      {tier}
                    </Button>
                  ))}
                </Row>
              </Col>
            ) : null}

            {chain === 'stx' ? (
              <Field
                label="Memo (optional)"
                value={memo}
                onChangeText={(value: string) => setMemo(value)}
                placeholder="Optional note (max 34 bytes)"
                maxLength={34}
                disabled={busy}
              />
            ) : null}

            {chainFeeSummary(chain) !== null ? (
              <Value tone="muted" fontSize="$2">
                {chainFeeSummary(chain)}
              </Value>
            ) : null}

            {!validation.ok && (recipient.length > 0 || amountText.length > 0) ? (
              <Value tone="muted" fontSize="$2">
                {validation.error}
              </Value>
            ) : null}

            <HoldToSend
              key={attempt}
              disabled={
                !validation.ok ||
                busy ||
                broadcastUncertain ||
                (chain === 'btc' && btcCoins?.verificationStatus !== 'verified')
              }
              busy={busy}
              symbol={meta.symbol}
              onConfirm={() => void handleSend()}
            />
          </Card>

          {chain === 'btc' ? (
            <Card title="Ordinals & Runes protection" gap="$2">
              {btcCoinsLoading ? (
                <Value tone="muted" fontSize="$2">
                  Checking coins for Ordinals and Runes…
                </Value>
              ) : btcCoins === null ? null : btcCoins.verificationStatus !== 'verified' ? (
                <Col gap="$1">
                  <Badge tone="warning">Sends paused: asset check unavailable</Badge>
                  <Value tone="muted" fontSize="$2">
                    {btcCoins.verificationReason ??
                      'Unable to verify Ordinals or Runes on your Bitcoin coins. Sends stay paused rather than spending unknown coins.'}
                  </Value>
                </Col>
              ) : btcCoins.protected.length === 0 ? (
                <Value tone="muted" fontSize="$2">
                  {btcCoins.spendable.length > btcCoins.cardinal.length
                    ? `${btcCoins.cardinal.length} clean coin(s) and ${btcCoins.spendable.length - btcCoins.cardinal.length} explicitly unprotected asset coin(s) spendable.`
                    : `All ${btcCoins.cardinal.length} confirmed coin(s) verified clean of Ordinals and Runes.`}
                </Value>
              ) : (
                <Col gap="$2">
                  <Badge tone="info">
                    {`${btcCoins.protected.length} protected coin(s) held back`}
                  </Badge>
                  {btcCoins.protected.map((coin) => (
                    <Card key={coin.outpoint} gap="$2">
                      <Row justifyContent="space-between" gap="$2">
                        <MonoValue value={coin.outpoint} head={8} tail={6} />
                        <Value fontSize="$2">{`${coin.utxo.valueSats.toString()} sats`}</Value>
                      </Row>
                      {coin.reasons.map((reason) => (
                        <Value key={reason} tone="muted" fontSize="$2">
                          {`Held back: ${reason}`}
                        </Value>
                      ))}
                      {coin.canMoveSafely ? (
                        <Row gap="$2" flexWrap="wrap">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busy}
                            onPress={() => {
                              setMovingCoin(coin);
                              setError(null);
                            }}
                          >
                            Move coin safely
                          </Button>
                          {coin.remainingProtectedAssets.map((asset) => (
                            <Button
                              key={asset.id}
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onPress={() => {
                                void unprotectAssets([asset.id]).catch((err) => {
                                  setError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not save unprotect choice.'
                                  );
                                });
                              }}
                            >
                              {`Unprotect ${asset.label}`}
                            </Button>
                          ))}
                        </Row>
                      ) : null}
                    </Card>
                  ))}
                </Col>
              )}

              {movingCoin !== null ? (
                <Card borderColor="$primary" title="Move protected coin" gap="$2">
                  <Value tone="muted" fontSize="$2">
                    Moves this exact coin ({movingCoin.utxo.valueSats.toString()} sats) intact to
                    another Bitcoin address you own. A separate verified coin pays the network fee.
                  </Value>
                  <Field
                    label="Destination BTC address"
                    value={moveRecipient}
                    onChangeText={(value: string) => setMoveRecipient(value)}
                    placeholder="bc1p…"
                    autoCapitalize="none"
                    autoCorrect={false}
                    disabled={busy}
                  />
                  <Row gap="$2">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={busy || !validateAddress('btc', moveRecipient.trim()).valid}
                      onPress={() => void handleMoveProtectedCoin()}
                    >
                      Sign & move coin
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onPress={() => {
                        setMovingCoin(null);
                        setMoveRecipient('');
                      }}
                    >
                      Cancel
                    </Button>
                  </Row>
                </Card>
              ) : null}
            </Card>
          ) : null}

          <Button variant="ghost" disabled={busy} onPress={() => router.back()}>
            Cancel
          </Button>
        </>
      )}
    </ScrollView>
  );
}
