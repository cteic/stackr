import { chainMeta, validateAddress } from '@stackr/models';
import type { SignerChain } from '@stackr/signer';
import { useState } from 'react';

import type { BtcFeeTier } from '../background/send.js';
import type { PopupCommand, SendOutcomeView, SendQuoteView } from '../messages.js';
import { errorMessage } from './popup-client.js';
import { canConfirmSend, stepForOutcome, type SendStep } from './send-flow.js';
import { styles, truncateMiddle } from './styles.js';

const CHAIN_ORDER: readonly SignerChain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];
const BTC_FEE_TIERS: readonly BtcFeeTier[] = ['slow', 'medium', 'fast'];
const STX_MAX_MEMO_BYTES = 34;

const RECIPIENT_PLACEHOLDERS: Record<SignerChain, string> = {
  btc: 'bc1p… / bc1q…',
  stx: 'SP…',
  eth: '0x… (40 hex chars)',
  sol: 'Base58 Solana address',
  sui: '0x… (64 hex chars)',
};

const AMOUNT_PLACEHOLDERS: Record<SignerChain, string> = {
  btc: '0.001',
  stx: '10',
  eth: '0.05',
  sol: '0.5',
  sui: '5',
};

/** Runs a popup command and returns its parsed data. Injected so tests can drive the panel. */
export interface SendCommands {
  quote(command: Extract<PopupCommand, { type: 'quoteSend' }>): Promise<SendQuoteView>;
  confirm(command: Extract<PopupCommand, { type: 'confirmSend' }>): Promise<SendOutcomeView>;
  rebroadcast(
    command: Extract<PopupCommand, { type: 'rebroadcastSend' }>
  ): Promise<SendOutcomeView>;
}

function isPositiveDecimalAmount(text: string, maxDecimals: number): boolean {
  const trimmed = text.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) return false;
  const [, frac = ''] = trimmed.split('.');
  if (frac.length > maxDecimals) return false;
  return /[1-9]/.test(trimmed);
}

export interface SendPanelProps {
  fromAddresses: Record<SignerChain, string>;
  balances: Partial<Record<SignerChain, string>>;
  commands: SendCommands;
  /** Called after a send is accepted, so balances can refresh. */
  onSent: (chain: SignerChain) => void;
}

export function SendPanel({ fromAddresses, balances, commands, onSent }: SendPanelProps) {
  const [chain, setChain] = useState<SignerChain>('btc');
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [feeTier, setFeeTier] = useState<BtcFeeTier>('medium');
  const [memo, setMemo] = useState('');
  const [step, setStep] = useState<SendStep>({ kind: 'form' });
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedTxid, setCopiedTxid] = useState(false);

  function resetForm(nextChain?: SignerChain) {
    if (nextChain !== undefined) setChain(nextChain);
    setRecipient('');
    setAmount('');
    setMemo('');
    setStep({ kind: 'form' });
    setAcknowledged(false);
    setError(null);
    setCopiedTxid(false);
  }

  async function handleReview(max: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setAcknowledged(false);
    try {
      const quote = await commands.quote({
        type: 'quoteSend',
        chain,
        recipient: recipient.trim(),
        amountText: max ? '' : amount.trim(),
        feeTier: chain === 'btc' ? feeTier : undefined,
        memo: chain === 'stx' && memo.trim().length > 0 ? memo.trim() : undefined,
        ...(max ? { max: true } : {}),
      });
      // The field shows the quoted amount, so the form and the review agree.
      if (max && quote.amountText !== undefined) setAmount(quote.amountText);
      setStep({ kind: 'review', quote });
    } catch (err) {
      setError(`Could not prepare this send: ${errorMessage(err, 'unknown error')}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm() {
    if (!canConfirmSend(step, acknowledged, busy) || step.kind !== 'review') return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await commands.confirm({
        type: 'confirmSend',
        quoteId: step.quote.quoteId,
        acknowledgeHeuristic: acknowledged,
      });
      setStep(stepForOutcome(outcome));
      if (outcome.status === 'accepted') onSent(outcome.chain);
    } catch (err) {
      // Nothing was broadcast (the fee rose, a coin moved, or the quote
      // expired), and the quote is spent: review again for a fresh one.
      setStep({ kind: 'form' });
      setError(`Not sent: ${errorMessage(err, 'the send could not be signed')}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckAgain() {
    if (step.kind !== 'uncertain' || busy) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await commands.rebroadcast({
        type: 'rebroadcastSend',
        retryId: step.retryId,
      });
      setStep(stepForOutcome(outcome));
      if (outcome.status === 'accepted') onSent(outcome.chain);
    } catch (err) {
      setError(errorMessage(err, 'Could not check the transaction again'));
    } finally {
      setBusy(false);
    }
  }

  function handleCopyTxid(txid: string) {
    void navigator.clipboard
      .writeText(txid)
      .then(() => {
        setCopiedTxid(true);
        setTimeout(() => setCopiedTxid(false), 1500);
      })
      .catch(() => setError('Could not copy to the clipboard'));
  }

  const symbol = chainMeta[chain].symbol;
  const balance = balances[chain];

  return (
    <div style={styles.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontWeight: 600 }}>Send {chain.toUpperCase()}</div>
        <div style={styles.muted}>
          {balance !== undefined ? `Bal: ${balance} ${symbol}` : 'Bal: …'}
        </div>
      </div>

      {step.kind === 'form' ? (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {CHAIN_ORDER.map((option) => (
            <button
              key={option}
              style={{
                ...(chain === option ? styles.primaryBtn : styles.secondaryBtn),
                flex: 1,
                padding: '6px 6px',
              }}
              disabled={busy}
              onClick={() => resetForm(option)}
            >
              {option.toUpperCase()}
            </button>
          ))}
        </div>
      ) : null}

      {error !== null ? (
        <div role="alert" style={styles.errorBox}>
          {error}
        </div>
      ) : null}

      {step.kind === 'form' ? (
        <SendForm
          chain={chain}
          recipient={recipient}
          amount={amount}
          feeTier={feeTier}
          memo={memo}
          busy={busy}
          onRecipient={(value) => {
            setRecipient(value);
            setError(null);
          }}
          onAmount={(value) => {
            setAmount(value);
            setError(null);
          }}
          onFeeTier={setFeeTier}
          onMemo={(value) => {
            setMemo(value);
            setError(null);
          }}
          onReview={() => void handleReview(false)}
          onMax={() => void handleReview(true)}
        />
      ) : null}

      {step.kind === 'review' ? (
        <SendReview
          quote={step.quote}
          from={fromAddresses[step.quote.chain]}
          acknowledged={acknowledged}
          canConfirm={canConfirmSend(step, acknowledged, busy)}
          busy={busy}
          onAcknowledge={setAcknowledged}
          onBack={() => {
            setError(null);
            setStep({ kind: 'form' });
          }}
          onConfirm={() => void handleConfirm()}
        />
      ) : null}

      {step.kind === 'uncertain' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div role="status" style={styles.warningBox}>
            This transaction may have been sent. Do not send it again. Use Check again to resend the
            same signed transaction, which cannot pay twice.
          </div>
          <div style={styles.muted}>Reason: {step.reason}</div>
          <button style={styles.primaryBtn} disabled={busy} onClick={() => void handleCheckAgain()}>
            {busy ? 'Checking…' : 'Check again'}
          </button>
        </div>
      ) : null}

      {step.kind === 'rejected' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div role="alert" style={styles.errorBox}>
            Not sent. The network refused this transaction: {step.reason}
          </div>
          <button style={styles.secondaryBtn} onClick={() => setStep({ kind: 'form' })}>
            Edit and review again
          </button>
        </div>
      ) : null}

      {step.kind === 'sent' ? (
        <>
          <div
            style={{
              background: '#000',
              border: '1px solid #00d68f',
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: 11,
            }}
          >
            <div style={{ fontWeight: 700, color: '#00d68f' }}>
              {step.chain.toUpperCase()} transaction sent
            </div>
            <div>
              <span style={styles.muted}>Network fee: </span>
              <span>{step.feeLabel}</span>
            </div>
            <div style={{ wordBreak: 'break-all' }}>
              <div style={styles.muted}>TxID</div>
              <div>{step.txid}</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              style={{ ...styles.primaryBtn, flex: 1 }}
              onClick={() => handleCopyTxid(step.txid)}
            >
              {copiedTxid ? 'Copied TxID' : 'Copy TxID'}
            </button>
            <button style={{ ...styles.secondaryBtn, flex: 1 }} onClick={() => resetForm()}>
              Send another
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

interface SendFormProps {
  chain: SignerChain;
  recipient: string;
  amount: string;
  feeTier: BtcFeeTier;
  memo: string;
  busy: boolean;
  onRecipient: (value: string) => void;
  onAmount: (value: string) => void;
  onFeeTier: (tier: BtcFeeTier) => void;
  onMemo: (value: string) => void;
  onReview: () => void;
  onMax: () => void;
}

function SendForm({
  chain,
  recipient,
  amount,
  feeTier,
  memo,
  busy,
  onRecipient,
  onAmount,
  onFeeTier,
  onMemo,
  onReview,
  onMax,
}: SendFormProps) {
  const trimmedRecipient = recipient.trim();
  const recipientCheck =
    trimmedRecipient.length > 0 ? validateAddress(chain, trimmedRecipient) : null;
  const amountOk = isPositiveDecimalAmount(amount, chainMeta[chain].decimals);
  const memoBytes = new TextEncoder().encode(memo.trim()).length;
  const memoOk = chain !== 'stx' || memoBytes <= STX_MAX_MEMO_BYTES;
  const canReview = recipientCheck?.valid === true && amountOk && memoOk && !busy;
  const canMax = recipientCheck?.valid === true && memoOk && !busy;

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <label style={styles.muted} htmlFor="send-recipient">
          Recipient Address ({chain.toUpperCase()})
        </label>
        <input
          id="send-recipient"
          style={styles.input}
          placeholder={RECIPIENT_PLACEHOLDERS[chain]}
          value={recipient}
          onChange={(e) => onRecipient(e.target.value)}
        />
        {recipientCheck !== null && !recipientCheck.valid ? (
          <div style={{ color: '#ff5247', fontSize: 11 }}>{recipientCheck.error}</div>
        ) : null}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <label style={styles.muted} htmlFor="send-amount">
          Amount ({chain.toUpperCase()})
        </label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            id="send-amount"
            style={{ ...styles.input, flex: 1 }}
            inputMode="decimal"
            placeholder={AMOUNT_PLACEHOLDERS[chain]}
            value={amount}
            onChange={(e) => onAmount(e.target.value)}
          />
          <button
            style={styles.secondaryBtn}
            disabled={!canMax}
            title="Send the most you can after the network fee"
            onClick={onMax}
          >
            Max
          </button>
        </div>
      </div>

      {chain === 'btc' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={styles.muted}>Network Fee Tier</div>
          <div style={{ display: 'flex', gap: 6 }}>
            {BTC_FEE_TIERS.map((tier) => (
              <button
                key={tier}
                style={{
                  ...(feeTier === tier ? styles.primaryBtn : styles.secondaryBtn),
                  flex: 1,
                }}
                onClick={() => onFeeTier(tier)}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {chain === 'stx' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label style={styles.muted} htmlFor="send-memo">
            Memo (optional, {memoBytes}/{STX_MAX_MEMO_BYTES} bytes)
          </label>
          <input
            id="send-memo"
            style={styles.input}
            placeholder="Optional Stacks memo"
            value={memo}
            onChange={(e) => onMemo(e.target.value)}
          />
          {!memoOk ? (
            <div style={{ color: '#ff5247', fontSize: 11 }}>
              Memo cannot exceed {STX_MAX_MEMO_BYTES} bytes
            </div>
          ) : null}
        </div>
      ) : null}

      <button style={styles.primaryBtn} disabled={!canReview} onClick={onReview}>
        {busy ? 'Getting fee…' : 'Review Transfer'}
      </button>
    </>
  );
}

interface SendReviewProps {
  quote: SendQuoteView;
  from: string;
  acknowledged: boolean;
  canConfirm: boolean;
  busy: boolean;
  onAcknowledge: (value: boolean) => void;
  onBack: () => void;
  onConfirm: () => void;
}

function SendReview({
  quote,
  from,
  acknowledged,
  canConfirm,
  busy,
  onAcknowledge,
  onBack,
  onConfirm,
}: SendReviewProps) {
  return (
    <>
      <div
        style={{
          background: '#000',
          border: '1px solid #f5a623',
          padding: 10,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          fontSize: 11,
        }}
      >
        <div style={{ fontWeight: 700, color: '#f5a623' }}>Confirm Transfer</div>
        <ReviewRow label="From" value={truncateMiddle(from)} />
        <ReviewRow label="To" value={quote.recipient} />
        <ReviewRow label="Amount" value={quote.amountLabel} />
        <ReviewRow label="Network fee" value={quote.feeLabel} />
        {quote.details.map((detail) => (
          <ReviewRow key={detail.label} label={detail.label} value={detail.value} />
        ))}
        <ReviewRow label="Total debit" value={quote.totalLabel} strong />
      </div>

      {quote.maxNote !== undefined ? (
        <div role="note" style={styles.muted}>
          {quote.maxNote}
        </div>
      ) : null}

      {quote.notice !== undefined ? (
        <div role="status" data-testid="send-review-notice" style={styles.muted}>
          {quote.notice}
        </div>
      ) : null}

      {quote.protectionNotice !== null ? (
        <div style={{ ...styles.warningBox, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div>{quote.protectionNotice}</div>
          {quote.requiresAcknowledgement ? (
            <label style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontWeight: 400 }}>
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => onAcknowledge(e.target.checked)}
              />
              <span>I understand and want to send anyway</span>
            </label>
          ) : null}
        </div>
      ) : null}

      <div style={styles.muted}>
        The fee shown is the fee signed. Transactions cannot be reversed. Signing happens in the
        extension background; your recovery phrase never leaves it.
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={{ ...styles.secondaryBtn, flex: 1 }} disabled={busy} onClick={onBack}>
          Back
        </button>
        <button
          style={{ ...styles.primaryBtn, flex: 1 }}
          disabled={!canConfirm}
          onClick={onConfirm}
        >
          {busy ? 'Sending…' : 'Confirm & Send'}
        </button>
      </div>
    </>
  );
}

interface ReviewRowProps {
  label: string;
  value: string;
  strong?: boolean;
}

function ReviewRow({ label, value, strong = false }: ReviewRowProps) {
  return (
    <div style={{ wordBreak: 'break-all' }}>
      <span style={styles.muted}>{label}: </span>
      <span style={strong ? { fontWeight: 700 } : undefined}>{value}</span>
    </div>
  );
}
