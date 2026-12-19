import { BtcProtectionPanel } from '@/components/btc-protection-panel';
import { SendResultCard, SendReviewCard } from '@/components/send-review';
import { authenticateForReveal } from '@/lib/device-auth';
import { getSigner, useLocalWallet } from '@/lib/local-wallet-singleton';
import {
  describeSendQuote,
  executeProtectedCoinTransfer,
  executeSend,
  inspectBtcCoins,
  isSendChain,
  paymentKey,
  preQuoteError,
  quoteSend,
  rebroadcast,
  SEND_CHAINS,
  validateSendInput,
  type FeeTier,
  type InspectedBtcCoins,
  type SendChain,
  type SendQuote,
  type SendResult,
} from '@/lib/send-flow';
import { useUncertainPayments } from '@/lib/uncertain-payments-singleton';
import { useUnprotectedBtcAssets } from '@/lib/unprotected-assets-singleton';
import type { UnprotectedAsset } from '@/lib/unprotected-assets-store';
import { chainMeta, validateAddress } from '@stackr/models';
import type { ProtectedBtcCoin } from '@stackr/services';
import {
  Badge,
  Button,
  Card,
  ChainBadge,
  Col,
  CopyButton,
  Field,
  Label,
  MonoValue,
  Row,
  Value,
} from '@stackr/wallet-ui';
import * as Clipboard from 'expo-clipboard';
import * as LocalAuthentication from 'expo-local-authentication';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from 'tamagui';

const FEE_TIERS: readonly FeeTier[] = ['slow', 'medium', 'fast'];

const SEND_AUTH_PROMPT = 'Confirm it is you to send';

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

type QuoteState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; quote: SendQuote; key: string }
  | { status: 'error'; message: string };

function authErrorMessage(auth: 'failed' | 'unavailable'): string {
  return auth === 'unavailable'
    ? 'A device passcode or biometric lock is needed to sign. Nothing was sent.'
    : 'Not confirmed. Nothing was signed or sent.';
}

function protectionNoticeFor(quote: SendQuote): string | null {
  return quote.chain === 'btc' ? quote.quote.protectionNotice : null;
}

export default function SendScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ chain?: string }>();
  const initialChain: SendChain = isSendChain(params.chain) ? params.chain : 'btc';
  const localWallet = useLocalWallet();

  const [chain, setChain] = useState<SendChain>(initialChain);
  const [recipient, setRecipient] = useState('');
  const [amountText, setAmountText] = useState('');
  const [memo, setMemo] = useState('');
  const [feeTier, setFeeTier] = useState<FeeTier>('medium');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoteState, setQuoteState] = useState<QuoteState>({ status: 'idle' });
  const [heuristicAck, setHeuristicAck] = useState(false);
  const [unprotectedAck, setUnprotectedAck] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  // The uncertain payment the result card's "send again" acts on.
  const [resultKey, setResultKey] = useState<string | null>(null);
  const [btcCoins, setBtcCoins] = useState<InspectedBtcCoins | null>(null);
  const [btcCoinsLoading, setBtcCoinsLoading] = useState(false);
  const [movingCoin, setMovingCoin] = useState<ProtectedBtcCoin | null>(null);
  const [moveRecipient, setMoveRecipient] = useState('');
  const [confirmingUnprotect, setConfirmingUnprotect] = useState<UnprotectedAsset | null>(null);
  const { unprotectedAssetIds, unprotectedAssets, unprotectAssets, reprotectAssets } =
    useUnprotectedBtcAssets(localWallet.addresses.btc);
  const uncertain = useUncertainPayments();

  const accepted = result?.status === 'accepted' ? result : null;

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
            protectionMode: 'unavailable',
            verificationStatus: 'failed',
            verificationReason: 'Could not read your Bitcoin coins.',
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
  }, [chain, unprotectedAssetIds, accepted]);

  const meta = chainMeta[chain];
  const validation = useMemo(
    () => validateSendInput({ chain, recipient, amountText }),
    [chain, recipient, amountText]
  );
  const formError = validation.ok
    ? preQuoteError({
        chain,
        recipient: validation.recipient,
        baseUnits: validation.baseUnits,
        memo,
      })
    : null;
  const currentKey = validation.ok
    ? paymentKey(chain, validation.recipient, validation.baseUnits)
    : null;
  const blockedPayment =
    currentKey === null ? undefined : uncertain.payments.find((p) => p.key === currentKey);
  const btcPaused = chain === 'btc' && btcCoins?.protectionMode === 'unavailable';

  const resetQuote = useCallback(() => {
    setQuoteState({ status: 'idle' });
    setHeuristicAck(false);
    setUnprotectedAck(false);
  }, []);

  const copyTxid = useCallback(async (txid: string) => {
    await Clipboard.setStringAsync(txid);
  }, []);

  const handleReview = useCallback(async (): Promise<void> => {
    if (!validation.ok || formError !== null || blockedPayment !== undefined || busy) return;
    setError(null);
    setResult(null);
    setHeuristicAck(false);
    setUnprotectedAck(false);
    setQuoteState({ status: 'loading' });
    try {
      const quote = await quoteSend({
        signer: getSigner(),
        chain,
        recipient: validation.recipient,
        baseUnits: validation.baseUnits,
        feeTier,
        memo,
        unprotectedAssetIds,
      });
      setQuoteState({
        status: 'ready',
        quote,
        key: paymentKey(chain, validation.recipient, validation.baseUnits),
      });
    } catch (err) {
      setQuoteState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Could not prepare this send.',
      });
    }
  }, [validation, formError, blockedPayment, busy, chain, feeTier, memo, unprotectedAssetIds]);

  const handleSend = useCallback(async (): Promise<void> => {
    if (quoteState.status !== 'ready' || busy) return;
    if (uncertain.payments.some((p) => p.key === quoteState.key)) return;
    setBusy(true);
    setError(null);
    try {
      const auth = await authenticateForReveal(LocalAuthentication, Platform.OS, SEND_AUTH_PROMPT);
      if (auth !== 'passed') {
        setError(authErrorMessage(auth));
        return;
      }
      const outcome = await executeSend({
        signer: getSigner(),
        quote: quoteState.quote,
        heuristicAcknowledged: heuristicAck,
        unprotectedAcknowledged: unprotectedAck,
        unprotectedAssetIds,
      });
      if (outcome.status === 'uncertain') {
        uncertain.record({
          key: quoteState.key,
          pending: outcome.pending,
          feeDisplay: outcome.feeDisplay,
          reason: outcome.reason,
        });
      }
      setResult(outcome);
      setResultKey(quoteState.key);
      resetQuote();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signing or preparing the transaction failed.');
      resetQuote();
    } finally {
      setBusy(false);
    }
  }, [quoteState, busy, uncertain, heuristicAck, unprotectedAck, unprotectedAssetIds, resetQuote]);

  const handleRebroadcast = useCallback(
    async (key: string): Promise<void> => {
      const entry = uncertain.payments.find((p) => p.key === key);
      if (entry === undefined || busy) return;
      setBusy(true);
      setError(null);
      try {
        const outcome = await rebroadcast(entry.pending, entry.feeDisplay);
        if (outcome.status === 'uncertain') {
          uncertain.record({ ...entry, reason: outcome.reason });
        } else {
          uncertain.forget(key);
        }
        setResult(outcome);
        setResultKey(key);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not send the transaction again.');
      } finally {
        setBusy(false);
      }
    },
    [uncertain, busy]
  );

  const handleMoveProtectedCoin = useCallback(async (): Promise<void> => {
    if (movingCoin === null || busy) return;
    const recipientCheck = validateAddress('btc', moveRecipient.trim());
    if (!recipientCheck.valid) {
      setError(recipientCheck.error ?? 'Enter a valid destination BTC address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const auth = await authenticateForReveal(LocalAuthentication, Platform.OS, SEND_AUTH_PROMPT);
      if (auth !== 'passed') {
        setError(authErrorMessage(auth));
        return;
      }
      const outcome = await executeProtectedCoinTransfer({
        signer: getSigner(),
        protectedCoin: movingCoin.utxo,
        recipient: moveRecipient.trim(),
        feeTier,
        unprotectedAssetIds,
      });
      const moveKey = `btc-move:${movingCoin.outpoint}`;
      if (outcome.status === 'uncertain') {
        uncertain.record({
          key: moveKey,
          pending: outcome.pending,
          feeDisplay: outcome.feeDisplay,
          reason: outcome.reason,
        });
      }
      setMovingCoin(null);
      setMoveRecipient('');
      setResult(outcome);
      setResultKey(moveKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Protected coin move failed.');
    } finally {
      setBusy(false);
    }
  }, [movingCoin, moveRecipient, busy, feeTier, unprotectedAssetIds, uncertain]);

  const handleConfirmUnprotect = useCallback(async (): Promise<void> => {
    if (confirmingUnprotect === null) return;
    const asset = confirmingUnprotect;
    setConfirmingUnprotect(null);
    resetQuote();
    try {
      await unprotectAssets([asset]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the unprotect choice.');
    }
  }, [confirmingUnprotect, unprotectAssets, resetQuote]);

  const reviewDisabled =
    !validation.ok ||
    formError !== null ||
    blockedPayment !== undefined ||
    busy ||
    quoteState.status === 'loading' ||
    btcPaused;

  const failedResult = result !== null && result.status !== 'accepted' ? result : null;

  return (
    <ScrollView flex={1} backgroundColor="background" keyboardShouldPersistTaps="handled">
      <Col padding="4" paddingTop={insets.top + 16} paddingBottom={insets.bottom + 24} gap="4">
        <Row justifyContent="space-between" gap="2">
          <Value emphasis>Send</Value>
          <ChainBadge chain={chain} />
        </Row>

        <Row gap="2" flexWrap="wrap">
          {SEND_CHAINS.map((option) => (
            <Button
              key={option}
              size="sm"
              flexGrow={1}
              variant={chain === option ? 'primary' : 'secondary'}
              disabled={busy}
              onPress={() => {
                setChain(option);
                setError(null);
                setResult(null);
                resetQuote();
              }}
            >
              {chainMeta[option].symbol}
            </Button>
          ))}
        </Row>

        {accepted !== null ? (
          <Card title="Transaction broadcast" borderColor="success">
            <Badge tone="success">Submitted to network</Badge>
            <Col gap="1">
              <Label>Transaction ID</Label>
              <MonoValue value={accepted.txid} head={12} tail={10} />
            </Col>
            <Col gap="1">
              <Label>Network fee</Label>
              <Value fontSize="3">{accepted.feeDisplay}</Value>
            </Col>
            <Row justifyContent="space-between" gap="2">
              <CopyButton value={accepted.txid} label="Copy txid" copy={copyTxid} />
              <Button variant="primary" size="sm" onPress={() => router.back()}>
                Done
              </Button>
            </Row>
          </Card>
        ) : (
          <>
            {failedResult === null ? null : (
              <SendResultCard
                result={failedResult}
                busy={busy}
                onRebroadcast={() => {
                  if (resultKey !== null) void handleRebroadcast(resultKey);
                }}
                onCheckActivity={() => router.push('/(wallet)/activity')}
                onDismiss={() => setResult(null)}
              />
            )}

            {error === null ? null : (
              <Card borderColor="destructive" gap="2">
                <Badge tone="danger">Not sent</Badge>
                <Value tone="negative" fontSize="2">
                  {error}
                </Value>
              </Card>
            )}

            {blockedPayment === undefined || failedResult !== null ? null : (
              <Card borderColor="warning" gap="2">
                <Badge tone="warning">May already be sent</Badge>
                <Value fontSize="2">
                  An earlier send of this exact payment got no clear answer. Check your activity, or
                  send the same signed transaction again.
                </Value>
                <Row gap="2" flexWrap="wrap">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busy}
                    onPress={() => void handleRebroadcast(blockedPayment.key)}
                  >
                    Send same transaction again
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onPress={() => uncertain.forget(blockedPayment.key)}
                  >
                    I checked: it was not sent
                  </Button>
                </Row>
              </Card>
            )}

            <Card title={`Send ${meta.name}`}>
              <Field
                label="Recipient address"
                value={recipient}
                onChangeText={(value: string) => {
                  setRecipient(value);
                  resetQuote();
                }}
                placeholder={recipientPlaceholder(chain)}
                autoCapitalize="none"
                autoCorrect={false}
                required
                disabled={busy}
              />

              <Field
                label={`Amount (${meta.symbol})`}
                value={amountText}
                onChangeText={(value: string) => {
                  setAmountText(value);
                  resetQuote();
                }}
                placeholder={amountPlaceholder(chain)}
                keyboardType="decimal-pad"
                required
                disabled={busy}
              />

              {chain === 'btc' ? (
                <Col gap="1">
                  <Label>Fee speed</Label>
                  <Row gap="2">
                    {FEE_TIERS.map((tier) => (
                      <Button
                        key={tier}
                        size="sm"
                        flexGrow={1}
                        variant={feeTier === tier ? 'primary' : 'secondary'}
                        disabled={busy}
                        onPress={() => {
                          setFeeTier(tier);
                          resetQuote();
                        }}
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
                  onChangeText={(value: string) => {
                    setMemo(value);
                    resetQuote();
                  }}
                  placeholder="Optional note, up to 34 bytes"
                  maxLength={34}
                  disabled={busy}
                />
              ) : null}

              {!validation.ok && (recipient.length > 0 || amountText.length > 0) ? (
                <Value tone="muted" fontSize="2">
                  {validation.error}
                </Value>
              ) : null}

              {formError === null ? null : (
                <Value tone="negative" fontSize="2">
                  {formError}
                </Value>
              )}

              {quoteState.status === 'error' ? (
                <Value tone="negative" fontSize="2">
                  {`Could not prepare this send. ${quoteState.message}`}
                </Value>
              ) : null}

              {quoteState.status === 'ready' ? null : (
                <Button
                  testID="send-review"
                  variant="primary"
                  disabled={reviewDisabled}
                  onPress={() => void handleReview()}
                >
                  {quoteState.status === 'loading' ? 'Getting fee…' : 'Review send'}
                </Button>
              )}
            </Card>

            {quoteState.status === 'ready' ? (
              <SendReviewCard
                rows={describeSendQuote(quoteState.quote)}
                symbol={meta.symbol}
                busy={busy}
                protectionNotice={protectionNoticeFor(quoteState.quote)}
                heuristicAcknowledged={heuristicAck}
                onToggleHeuristicAck={() => setHeuristicAck((current) => !current)}
                unprotectedSpends={
                  quoteState.quote.chain === 'btc' ? quoteState.quote.unprotectedSpends : []
                }
                unprotectedAcknowledged={unprotectedAck}
                onToggleUnprotectedAck={() => setUnprotectedAck((current) => !current)}
                onConfirm={() => void handleSend()}
                onEdit={resetQuote}
              />
            ) : null}

            {chain === 'btc' ? (
              <BtcProtectionPanel
                loading={btcCoinsLoading}
                coins={btcCoins}
                movingCoin={movingCoin}
                moveRecipient={moveRecipient}
                busy={busy}
                confirmingUnprotect={confirmingUnprotect}
                unprotectedAssets={unprotectedAssets}
                onStartMove={(coin) => {
                  setMovingCoin(coin);
                  setError(null);
                }}
                onRequestUnprotect={setConfirmingUnprotect}
                onConfirmUnprotect={() => void handleConfirmUnprotect()}
                onCancelUnprotect={() => setConfirmingUnprotect(null)}
                onReprotect={(assetId) => {
                  resetQuote();
                  void reprotectAssets([assetId]).catch((err: unknown) => {
                    setError(
                      err instanceof Error ? err.message : 'Could not save the protect choice.'
                    );
                  });
                }}
                onChangeMoveRecipient={setMoveRecipient}
                onSubmitMove={() => void handleMoveProtectedCoin()}
                onCancelMove={() => {
                  setMovingCoin(null);
                  setMoveRecipient('');
                }}
              />
            ) : null}

            <Button variant="ghost" disabled={busy} onPress={() => router.back()}>
              Cancel
            </Button>
          </>
        )}
      </Col>
    </ScrollView>
  );
}
