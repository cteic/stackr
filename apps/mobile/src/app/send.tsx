import { BtcProtectionPanel } from '@/components/btc-protection-panel';
import { SendResultCard, SendReviewCard, SendSentCard } from '@/components/send-review';
import { authenticateForReveal } from '@/lib/device-auth';
import { getSigner, useLocalWallet } from '@/lib/local-wallet-singleton';
import {
  createQuoteSequencer,
  runMove,
  runMoveQuote,
  runQuote,
  runRebroadcast,
  runSend,
  type SignedRun,
} from '@/lib/send-controller';
import {
  describeMoveQuote,
  describeSendQuote,
  executeProtectedCoinMove,
  executeSend,
  inspectBtcCoins,
  isSendChain,
  moveKey,
  paymentKey,
  preQuoteError,
  quoteAmountText,
  quoteProtectedCoinMove,
  quoteSend,
  rebroadcast,
  SEND_CHAINS,
  validateSendInput,
  type FeeTier,
  type InspectedBtcCoins,
  type ProtectedCoinMoveQuote,
  type SendChain,
  type SendQuote,
  type SendResult,
} from '@/lib/send-flow';
import { useUncertainPayments } from '@/lib/uncertain-payments-singleton';
import { useUnprotectedBtcAssets } from '@/lib/unprotected-assets-singleton';
import type { UnprotectedAsset } from '@/lib/unprotected-assets-store';
import { chainMeta, validateAddress } from '@stackr/models';
import type { ProtectedBtcCoin } from '@stackr/services';
import { Badge, Button, Card, ChainBadge, Col, Field, Label, Row, Value } from '@stackr/wallet-ui';
import * as Clipboard from 'expo-clipboard';
import * as LocalAuthentication from 'expo-local-authentication';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  | { status: 'ready'; quote: SendQuote }
  | { status: 'error'; message: string };

type MoveQuoteState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; quote: ProtectedCoinMoveQuote }
  | { status: 'error'; message: string };

function authErrorMessage(auth: 'failed' | 'unavailable'): string {
  return auth === 'unavailable'
    ? 'A device passcode or biometric lock is needed to sign. Nothing was sent.'
    : 'Not confirmed. Nothing was signed or sent.';
}

function authenticateToSend() {
  return authenticateForReveal(LocalAuthentication, Platform.OS, SEND_AUTH_PROMPT);
}

function protectionNoticeFor(quote: SendQuote): string | null {
  return quote.chain === 'btc' ? quote.quote.protectionNotice : null;
}

interface BlockedPaymentCardProps {
  busy: boolean;
  onRebroadcast: () => void;
  onOverride: () => void;
}

function BlockedPaymentCard({ busy, onRebroadcast, onOverride }: BlockedPaymentCardProps) {
  return (
    <Card borderColor="warning" gap="2">
      <Badge tone="warning">May already be sent</Badge>
      <Value fontSize="2">
        An earlier send of this exact payment got no clear answer. Check your activity, or send the
        same signed transaction again.
      </Value>
      <Row gap="2" flexWrap="wrap">
        <Button variant="primary" size="sm" disabled={busy} onPress={onRebroadcast}>
          Send same transaction again
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onPress={onOverride}>
          I checked: it was not sent
        </Button>
      </Row>
    </Card>
  );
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
  const [moveQuote, setMoveQuote] = useState<MoveQuoteState>({ status: 'idle' });
  const quoteSequencer = useRef(createQuoteSequencer()).current;
  const moveSequencer = useRef(createQuoteSequencer()).current;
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
  const blockedMove =
    movingCoin === null
      ? undefined
      : uncertain.payments.find((p) => p.key === moveKey(movingCoin.outpoint));
  const fieldsLocked = busy || quoteState.status === 'loading' || quoteState.status === 'ready';
  const btcPaused = chain === 'btc' && btcCoins?.protectionMode === 'unavailable';

  const resetQuote = useCallback(() => {
    quoteSequencer.cancel();
    setQuoteState({ status: 'idle' });
    setHeuristicAck(false);
    setUnprotectedAck(false);
  }, [quoteSequencer]);

  const resetMove = useCallback(() => {
    moveSequencer.cancel();
    setMoveQuote({ status: 'idle' });
  }, [moveSequencer]);

  const showSigned = useCallback((run: SignedRun): void => {
    if (run.status === 'auth') {
      setError(authErrorMessage(run.auth));
      return;
    }
    if (run.status === 'blocked') return;
    setResult(run.result);
    setResultKey(run.key);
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
    const run = await runQuote(quoteSequencer, () =>
      quoteSend({
        signer: getSigner(),
        chain,
        recipient: validation.recipient,
        baseUnits: validation.baseUnits,
        feeTier,
        memo,
        unprotectedAssetIds,
      })
    );
    if (run.status === 'stale') return;
    setQuoteState(run);
  }, [
    validation,
    formError,
    blockedPayment,
    busy,
    chain,
    feeTier,
    memo,
    unprotectedAssetIds,
    quoteSequencer,
  ]);

  const handleSend = useCallback(async (): Promise<void> => {
    if (quoteState.status !== 'ready' || busy) return;
    setBusy(true);
    setError(null);
    try {
      const run = await runSend({
        quote: quoteState.quote,
        blocks: uncertain,
        authenticate: authenticateToSend,
        execute: (quote) =>
          executeSend({
            signer: getSigner(),
            quote,
            heuristicAcknowledged: heuristicAck,
            unprotectedAcknowledged: unprotectedAck,
            unprotectedAssetIds,
          }),
      });
      showSigned(run);
      if (run.status !== 'auth') resetQuote();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signing or preparing the transaction failed.');
      resetQuote();
    } finally {
      setBusy(false);
    }
  }, [
    quoteState,
    busy,
    uncertain,
    heuristicAck,
    unprotectedAck,
    unprotectedAssetIds,
    resetQuote,
    showSigned,
  ]);

  const handleRebroadcast = useCallback(
    async (key: string): Promise<void> => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const outcome = await runRebroadcast({ key, blocks: uncertain, rebroadcast });
        if (outcome === null) return;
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

  const handleReviewMove = useCallback(async (): Promise<void> => {
    if (movingCoin === null || busy) return;
    setError(null);
    setResult(null);
    setMoveQuote({ status: 'loading' });
    const run = await runMoveQuote({
      outpoint: movingCoin.outpoint,
      blocks: uncertain,
      sequencer: moveSequencer,
      fetchQuote: () =>
        quoteProtectedCoinMove({
          signer: getSigner(),
          protectedCoin: movingCoin.utxo,
          recipient: moveRecipient,
          feeTier,
          unprotectedAssetIds,
        }),
    });
    if (run.status === 'stale') return;
    if (run.status === 'blocked') {
      setMoveQuote({ status: 'idle' });
      return;
    }
    setMoveQuote(run);
  }, [movingCoin, moveRecipient, busy, feeTier, unprotectedAssetIds, uncertain, moveSequencer]);

  const handleConfirmMove = useCallback(async (): Promise<void> => {
    if (moveQuote.status !== 'ready' || busy) return;
    setBusy(true);
    setError(null);
    try {
      const run = await runMove({
        quote: moveQuote.quote,
        blocks: uncertain,
        authenticate: authenticateToSend,
        execute: (quote) =>
          executeProtectedCoinMove({ signer: getSigner(), quote, unprotectedAssetIds }),
      });
      showSigned(run);
      if (run.status === 'done') {
        setMovingCoin(null);
        setMoveRecipient('');
      }
      if (run.status !== 'auth') resetMove();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Protected coin move failed.');
      resetMove();
    } finally {
      setBusy(false);
    }
  }, [moveQuote, busy, uncertain, unprotectedAssetIds, showSigned, resetMove]);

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

  const handleMax = useCallback(async (): Promise<void> => {
    const trimmed = recipient.trim();
    if (!validateAddress(chain, trimmed).valid || busy) return;
    setError(null);
    setResult(null);
    setHeuristicAck(false);
    setUnprotectedAck(false);
    setQuoteState({ status: 'loading' });
    const run = await runQuote(quoteSequencer, () =>
      quoteSend({
        signer: getSigner(),
        chain,
        recipient: trimmed,
        baseUnits: 0n,
        feeTier,
        memo,
        unprotectedAssetIds,
        max: true,
      })
    );
    if (run.status === 'stale') return;
    // The field shows the quoted amount, so the review and the form agree.
    if (run.status === 'ready') setAmountText(quoteAmountText(run.quote));
    setQuoteState(run);
  }, [recipient, chain, busy, feeTier, memo, unprotectedAssetIds, quoteSequencer]);

  const maxDisabled =
    !validateAddress(chain, recipient.trim()).valid ||
    busy ||
    quoteState.status === 'loading' ||
    btcPaused;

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
              disabled={fieldsLocked}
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
          <SendSentCard result={accepted} copy={copyTxid} onDone={() => router.back()} />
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
              <BlockedPaymentCard
                busy={busy}
                onRebroadcast={() => void handleRebroadcast(blockedPayment.key)}
                onOverride={() => void uncertain.forget(blockedPayment.key)}
              />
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
                disabled={fieldsLocked}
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
                disabled={fieldsLocked}
              />

              {quoteState.status === 'ready' ? null : (
                <Row gap="2" alignItems="center">
                  <Button
                    testID="send-max"
                    variant="secondary"
                    size="sm"
                    disabled={maxDisabled}
                    onPress={() => void handleMax()}
                  >
                    Max
                  </Button>
                  <Value tone="muted" fontSize="2" flexShrink={1}>
                    {`Fills the most you can send after the ${meta.symbol} network fee.`}
                  </Value>
                </Row>
              )}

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
                        disabled={fieldsLocked}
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
                  disabled={fieldsLocked}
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

              {quoteState.status === 'loading' ? (
                <Button variant="ghost" size="sm" onPress={resetQuote}>
                  Edit
                </Button>
              ) : null}
            </Card>

            {quoteState.status === 'ready' ? (
              <SendReviewCard
                rows={describeSendQuote(quoteState.quote)}
                symbol={meta.symbol}
                busy={busy}
                protectionNotice={protectionNoticeFor(quoteState.quote)}
                notice={quoteState.quote.notice}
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
                moveLocked={moveQuote.status === 'loading' || moveQuote.status === 'ready'}
                moveLoading={moveQuote.status === 'loading'}
                confirmingUnprotect={confirmingUnprotect}
                unprotectedAssets={unprotectedAssets}
                onStartMove={(coin) => {
                  resetMove();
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
                onSubmitMove={() => void handleReviewMove()}
                onCancelMove={() => {
                  resetMove();
                  setMovingCoin(null);
                  setMoveRecipient('');
                }}
              />
            ) : null}

            {chain === 'btc' && blockedMove !== undefined && failedResult === null ? (
              <BlockedPaymentCard
                busy={busy}
                onRebroadcast={() => void handleRebroadcast(blockedMove.key)}
                onOverride={() => void uncertain.forget(blockedMove.key)}
              />
            ) : null}

            {chain === 'btc' && moveQuote.status === 'error' ? (
              <Value tone="negative" fontSize="2">
                {`Could not prepare this move. ${moveQuote.message}`}
              </Value>
            ) : null}

            {chain === 'btc' && moveQuote.status === 'ready' ? (
              <SendReviewCard
                title="Review move"
                rows={describeMoveQuote(moveQuote.quote)}
                symbol="BTC"
                busy={busy}
                protectionNotice={null}
                heuristicAcknowledged={false}
                onToggleHeuristicAck={() => undefined}
                unprotectedSpends={[]}
                unprotectedAcknowledged={false}
                onToggleUnprotectedAck={() => undefined}
                onConfirm={() => void handleConfirmMove()}
                onEdit={resetMove}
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
