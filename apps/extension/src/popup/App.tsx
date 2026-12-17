import { chainMeta, validateAddress, type Transaction } from '@stackr/models';
import { fetchBalance, fetchTransactions, getExplorerUrl } from '@stackr/services';
import type { DerivedAccount, SignerChain } from '@stackr/signer';
import encodeQR from 'qr';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { PopupStateSnapshot } from '../background/index.js';
import type {
  BtcFeeTier,
  ExtensionBtcSendResult,
  ExtensionEthSendResult,
  ExtensionSolSendResult,
  ExtensionStxSendResult,
  ExtensionSuiSendResult,
} from '../background/send.js';
import { getChromeApi } from '../chrome-types.js';
import { filterExtensionActivity, formatExtensionActivityRow } from './activity-view.js';
import {
  estimateExtensionTransferPreview,
  formatBaseUnitsExact,
  type ExtensionFeePreview,
} from './send-fee-preview.js';

const CHAIN_ORDER: readonly SignerChain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];
const BTC_FEE_TIERS: readonly BtcFeeTier[] = ['slow', 'medium', 'fast'];

function sendRecipientPlaceholder(chain: SignerChain): string {
  switch (chain) {
    case 'btc':
      return 'bc1p… / bc1q…';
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

function sendAmountPlaceholder(chain: SignerChain): string {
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

const CHAIN_COLORS: Record<SignerChain, string> = {
  btc: '#f7931a',
  stx: '#7f80ff',
  eth: '#849eff',
  sol: '#b97cff',
  sui: '#4da2ff',
};

interface PopupResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

async function sendPopupCommand<T>(type: string, payload?: Record<string, unknown>): Promise<T> {
  const chromeApi = getChromeApi();
  const res = await chromeApi.runtime.sendMessage<PopupResponse<T>>({
    channel: 'stackr:popup',
    type,
    ...payload,
  });
  if (!res?.ok || res.data === undefined) {
    throw new Error(res?.error ?? 'Extension background did not respond');
  }
  return res.data;
}

function truncateMiddle(value: string): string {
  return value.length <= 16 ? value : `${value.slice(0, 8)}…${value.slice(-6)}`;
}

function isPositiveDecimalAmount(text: string, maxDecimals: number): boolean {
  const trimmed = text.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) return false;
  const [, frac = ''] = trimmed.split('.');
  if (frac.length > maxDecimals) return false;
  return /[1-9]/.test(trimmed);
}

const styles = {
  shell: {
    padding: 16,
    display: 'flex',
    flexDirection: 'column' as const,
    gap: 12,
    minHeight: 560,
  },
  card: {
    background: '#060606',
    border: '1px solid rgba(255,255,255,0.12)',
    padding: 12,
    display: 'flex',
    flexDirection: 'column' as const,
    gap: 8,
  },
  input: {
    width: '100%',
    background: '#0a0a0a',
    color: '#e8e8e8',
    border: '1px solid rgba(255,255,255,0.2)',
    padding: '8px 10px',
    fontSize: 12,
  },
  primaryBtn: {
    background: '#00d68f',
    color: '#000000',
    border: '1px solid #00d68f',
    padding: '9px 12px',
    fontSize: 12,
    fontWeight: 700,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.6,
  },
  secondaryBtn: {
    background: '#121212',
    color: '#e8e8e8',
    border: '1px solid rgba(255,255,255,0.16)',
    padding: '7px 10px',
    fontSize: 11,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.5,
  },
  dangerBtn: {
    background: '#000000',
    color: '#ff5247',
    border: '1px solid #ff5247',
    padding: '7px 10px',
    fontSize: 11,
    textTransform: 'uppercase' as const,
    letterSpacing: 0.5,
  },
  muted: { color: 'rgba(255,255,255,0.52)', fontSize: 11 },
};

export function App() {
  const [snapshot, setSnapshot] = useState<PopupStateSnapshot | null>(null);
  const [tab, setTab] = useState<'accounts' | 'activity' | 'send' | 'approvals' | 'backup'>(
    'accounts'
  );
  const [activity, setActivity] = useState<Transaction[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityFilter, setActivityFilter] = useState<'all' | SignerChain>('all');
  const [setupMode, setSetupMode] = useState<'create' | 'import'>('create');
  const [password, setPassword] = useState('');
  const [mnemonicInput, setMnemonicInput] = useState('');
  const [revealedMnemonic, setRevealedMnemonic] = useState<string | null>(null);
  const [receiveAccount, setReceiveAccount] = useState<DerivedAccount | null>(null);
  const [copiedChain, setCopiedChain] = useState<string | null>(null);
  const [balances, setBalances] = useState<Partial<Record<SignerChain, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [sendChain, setSendChain] = useState<SignerChain>('btc');
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendFeeTier, setSendFeeTier] = useState<BtcFeeTier>('medium');
  const [sendMemo, setSendMemo] = useState('');
  const [sendStep, setSendStep] = useState<'form' | 'confirm' | 'sent'>('form');
  const [sendBusy, setSendBusy] = useState(false);
  const [sendEstimating, setSendEstimating] = useState(false);
  const [sendFeePreview, setSendFeePreview] = useState<ExtensionFeePreview | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<{
    chain: SignerChain;
    txid: string;
    feeLabel: string;
  } | null>(null);
  const [copiedTxid, setCopiedTxid] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const next = await sendPopupCommand<PopupStateSnapshot>('getState');
      setSnapshot(next);
      if (next.pendingApprovals.length > 0) {
        setTab('approvals');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load wallet state');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!snapshot?.unlocked || snapshot.accounts === null) return;
    const accounts = snapshot.accounts;
    let cancelled = false;
    for (const chain of CHAIN_ORDER) {
      const acct = accounts[chain];
      void fetchBalance(chain, acct.address)
        .then((res) => {
          if (!cancelled) {
            setBalances((prev) => ({ ...prev, [chain]: res.balance }));
          }
        })
        .catch(() => {
          // Individual chain read failures must not break the popup.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [snapshot?.unlocked, snapshot?.accounts]);

  const [activityError, setActivityError] = useState<string | null>(null);
  const activityReqIdRef = useRef(0);

  const loadActivity = useCallback(async (accounts: Record<SignerChain, DerivedAccount>) => {
    const reqId = activityReqIdRef.current + 1;
    activityReqIdRef.current = reqId;
    setActivityLoading(true);
    setActivityError(null);
    try {
      const results = await Promise.allSettled(
        CHAIN_ORDER.map((chain) => fetchTransactions(chain, accounts[chain].address))
      );
      if (activityReqIdRef.current !== reqId) return;

      const merged: Transaction[] = [];
      let succeededCount = 0;
      for (const res of results) {
        if (res.status === 'fulfilled') {
          succeededCount += 1;
          merged.push(...res.value);
        }
      }
      if (succeededCount === 0) {
        setActivityError('Could not load recent activity. Check network connectivity and retry.');
        return;
      }
      merged.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
      setActivity(merged.slice(0, 30));
    } finally {
      if (activityReqIdRef.current === reqId) {
        setActivityLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (tab !== 'activity' || !snapshot?.unlocked || snapshot.accounts === null) return;
    void loadActivity(snapshot.accounts);
  }, [tab, snapshot?.unlocked, snapshot?.accounts, loadActivity]);

  async function handleCreate() {
    setBusy(true);
    setError(null);
    try {
      const res = await sendPopupCommand<{ state: PopupStateSnapshot; mnemonic: string }>(
        'createWallet',
        { password }
      );
      setSnapshot(res.state);
      setRevealedMnemonic(res.mnemonic);
      setPassword('');
      setTab('backup');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create wallet');
    } finally {
      setBusy(false);
    }
  }

  async function handleImport() {
    setBusy(true);
    setError(null);
    try {
      const res = await sendPopupCommand<{ state: PopupStateSnapshot }>('importWallet', {
        password,
        mnemonic: mnemonicInput,
      });
      setSnapshot(res.state);
      setPassword('');
      setMnemonicInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import recovery phrase');
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlock() {
    setBusy(true);
    setError(null);
    try {
      const res = await sendPopupCommand<{ state: PopupStateSnapshot }>('unlock', { password });
      setSnapshot(res.state);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unlock failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleLock() {
    const res = await sendPopupCommand<{ state: PopupStateSnapshot }>('lock');
    setSnapshot(res.state);
    setRevealedMnemonic(null);
    setReceiveAccount(null);
    setTab('accounts');
    setSendStep('form');
    setSendError(null);
    setSendResult(null);
  }

  function resetSendForm(nextChain?: SignerChain) {
    if (nextChain !== undefined) {
      setSendChain(nextChain);
    }
    setSendRecipient('');
    setSendAmount('');
    setSendMemo('');
    setSendStep('form');
    setSendFeePreview(null);
    setSendError(null);
    setSendResult(null);
    setCopiedTxid(false);
  }

  async function handleReviewTransfer() {
    if (sendEstimating) return;
    setSendEstimating(true);
    setSendError(null);
    setSendFeePreview(null);
    try {
      const preview = await estimateExtensionTransferPreview({
        chain: sendChain,
        amountText: sendAmount.trim(),
        feeTier: sendFeeTier,
      });
      setSendFeePreview(preview);
      setSendStep('confirm');
    } catch (err) {
      setSendError(
        err instanceof Error
          ? `Could not estimate network fee: ${err.message}`
          : 'Could not estimate network fee before confirmation.'
      );
    } finally {
      setSendEstimating(false);
    }
  }

  async function handleConfirmSend() {
    if (sendBusy) return;
    setSendBusy(true);
    setSendError(null);
    try {
      switch (sendChain) {
        case 'btc': {
          const res = await sendPopupCommand<ExtensionBtcSendResult>('sendBtc', {
            recipient: sendRecipient.trim(),
            amountText: sendAmount.trim(),
            feeTier: sendFeeTier,
          });
          setSendResult({
            chain: 'btc',
            txid: res.txid,
            feeLabel: `${res.feeSats} sats`,
          });
          break;
        }
        case 'stx': {
          const res = await sendPopupCommand<ExtensionStxSendResult>('sendStx', {
            recipient: sendRecipient.trim(),
            amountText: sendAmount.trim(),
            memo: sendMemo.trim().length > 0 ? sendMemo.trim() : undefined,
          });
          setSendResult({
            chain: 'stx',
            txid: res.txid,
            feeLabel: `${res.feeMicroStx} uSTX`,
          });
          break;
        }
        case 'eth': {
          const res = await sendPopupCommand<ExtensionEthSendResult>('sendEth', {
            recipient: sendRecipient.trim(),
            amountText: sendAmount.trim(),
          });
          setSendResult({
            chain: 'eth',
            txid: res.txid,
            feeLabel: `${formatBaseUnitsExact(BigInt(res.estimatedFeeWei), 18)} ETH`,
          });
          break;
        }
        case 'sol': {
          const res = await sendPopupCommand<ExtensionSolSendResult>('sendSol', {
            recipient: sendRecipient.trim(),
            amountText: sendAmount.trim(),
          });
          setSendResult({
            chain: 'sol',
            txid: res.txid,
            feeLabel: `${formatBaseUnitsExact(BigInt(res.feeLamports), 9)} SOL`,
          });
          break;
        }
        case 'sui': {
          const res = await sendPopupCommand<ExtensionSuiSendResult>('sendSui', {
            recipient: sendRecipient.trim(),
            amountText: sendAmount.trim(),
          });
          setSendResult({
            chain: 'sui',
            txid: res.txid,
            feeLabel: `~${formatBaseUnitsExact(BigInt(res.estimatedFeeMist), 9)} SUI`,
          });
          break;
        }
      }
      setSendStep('sent');

      const acct = snapshot?.accounts?.[sendChain];
      if (acct !== undefined) {
        void fetchBalance(sendChain, acct.address)
          .then((bal) => {
            setBalances((prev) => ({ ...prev, [sendChain]: bal.balance }));
          })
          .catch(() => {
            // Balance refresh after broadcast is best-effort.
          });
      }
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Transaction broadcast failed');
    } finally {
      setSendBusy(false);
    }
  }

  function handleCopyTxid(txid: string) {
    void navigator.clipboard.writeText(txid).then(() => {
      setCopiedTxid(true);
      setTimeout(() => setCopiedTxid(false), 1500);
    });
  }

  async function handleResolve(id: string, approved: boolean) {
    const res = await sendPopupCommand<{ state: PopupStateSnapshot }>('resolveApproval', {
      id,
      approved,
    });
    setSnapshot(res.state);
  }

  async function handleReveal() {
    setError(null);
    try {
      const res = await sendPopupCommand<{ mnemonic: string }>('revealMnemonic', { password });
      setRevealedMnemonic(res.mnemonic);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not decrypt recovery phrase');
    }
  }

  function handleCopy(chain: SignerChain, address: string) {
    void navigator.clipboard.writeText(address).then(() => {
      setCopiedChain(chain);
      setTimeout(() => setCopiedChain(null), 1500);
    });
  }

  if (snapshot === null) {
    return (
      <div style={styles.shell}>
        <div>Loading Stackr Wallet…</div>
      </div>
    );
  }

  return (
    <div style={styles.shell}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          STACKR<span style={{ color: '#00d68f' }}>{'////'}</span>
        </div>
        {snapshot.unlocked ? (
          <button style={styles.secondaryBtn} onClick={() => void handleLock()}>
            Lock
          </button>
        ) : null}
      </div>

      {error !== null ? (
        <div style={{ ...styles.card, borderColor: '#ff5247', color: '#ff5247', fontSize: 12 }}>
          {error}
        </div>
      ) : null}

      {!snapshot.hasVault ? (
        <div style={styles.card}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              style={setupMode === 'create' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setSetupMode('create')}
            >
              Create Wallet
            </button>
            <button
              style={setupMode === 'import' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setSetupMode('import')}
            >
              Import Phrase
            </button>
          </div>
          <div style={styles.muted}>
            One local BIP-39 phrase for BTC, STX, ETH, SOL, SUI, and Hyperliquid. Encrypted with
            PBKDF2-SHA256 + AES-256-GCM.
          </div>
          {setupMode === 'import' ? (
            <textarea
              rows={3}
              style={styles.input}
              placeholder="Enter your 12- or 24-word recovery phrase"
              value={mnemonicInput}
              onChange={(e) => setMnemonicInput(e.target.value)}
            />
          ) : null}
          <input
            type="password"
            style={styles.input}
            placeholder="Vault password (min 8 characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            style={styles.primaryBtn}
            disabled={busy || password.length < 8}
            onClick={() => void (setupMode === 'create' ? handleCreate() : handleImport())}
          >
            {setupMode === 'create' ? 'Generate Encrypted Vault' : 'Import & Encrypt Vault'}
          </button>
        </div>
      ) : !snapshot.unlocked ? (
        <div style={styles.card}>
          <div style={{ fontWeight: 600 }}>Unlock Stackr Wallet</div>
          <input
            type="password"
            style={styles.input}
            placeholder="Enter vault password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            style={styles.primaryBtn}
            disabled={busy || password.length === 0}
            onClick={() => void handleUnlock()}
          >
            Unlock
          </button>
        </div>
      ) : receiveAccount !== null ? (
        <div style={styles.card}>
          <div style={{ fontWeight: 600 }}>
            Receive {chainMeta[receiveAccount.chain].name} ({chainMeta[receiveAccount.chain].symbol}
            )
          </div>
          <div
            style={{
              background: '#ffffff',
              padding: 12,
              alignSelf: 'center',
              width: 196,
              height: 196,
            }}
            dangerouslySetInnerHTML={{ __html: encodeQR(receiveAccount.address, 'svg') }}
          />
          <div style={{ fontSize: 11, wordBreak: 'break-all' }}>{receiveAccount.address}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              style={styles.primaryBtn}
              onClick={() => handleCopy(receiveAccount.chain, receiveAccount.address)}
            >
              {copiedChain === receiveAccount.chain ? 'Copied' : 'Copy Address'}
            </button>
            <button style={styles.secondaryBtn} onClick={() => setReceiveAccount(null)}>
              Back
            </button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              style={tab === 'accounts' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setTab('accounts')}
            >
              Accounts
            </button>
            <button
              style={tab === 'activity' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setTab('activity')}
            >
              Activity
            </button>
            <button
              style={tab === 'send' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setTab('send')}
            >
              Send
            </button>
            <button
              style={tab === 'approvals' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setTab('approvals')}
            >
              {`Requests (${snapshot.pendingApprovals.length})`}
            </button>
            <button
              style={tab === 'backup' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setTab('backup')}
            >
              Backup
            </button>
          </div>

          {tab === 'accounts' && snapshot.accounts !== null ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {CHAIN_ORDER.map((chain) => {
                const acct = snapshot.accounts![chain];
                const meta = chainMeta[chain];
                return (
                  <div key={chain} style={styles.card}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            background: CHAIN_COLORS[chain],
                            display: 'inline-block',
                          }}
                        />
                        <span style={{ fontWeight: 600 }}>{meta.name}</span>
                      </div>
                      <span style={{ fontWeight: 600 }}>
                        {balances[chain] !== undefined ? `${balances[chain]} ${meta.symbol}` : '…'}
                      </span>
                    </div>
                    <div style={styles.muted}>{truncateMiddle(acct.address)}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        style={styles.secondaryBtn}
                        onClick={() => handleCopy(chain, acct.address)}
                      >
                        {copiedChain === chain ? 'Copied' : 'Copy'}
                      </button>
                      <button style={styles.secondaryBtn} onClick={() => setReceiveAccount(acct)}>
                        QR
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {tab === 'send' && snapshot.accounts !== null ? (
            <div style={styles.card}>
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <div style={{ fontWeight: 600 }}>Send {sendChain.toUpperCase()}</div>
                <div style={styles.muted}>
                  {balances[sendChain] !== undefined
                    ? `Bal: ${balances[sendChain]} ${chainMeta[sendChain].symbol}`
                    : 'Bal: …'}
                </div>
              </div>

              {sendStep !== 'sent' ? (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {CHAIN_ORDER.map((option) => (
                    <button
                      key={option}
                      style={{
                        ...(sendChain === option ? styles.primaryBtn : styles.secondaryBtn),
                        flex: 1,
                        padding: '6px 6px',
                      }}
                      disabled={sendBusy}
                      onClick={() => resetSendForm(option)}
                    >
                      {option.toUpperCase()}
                    </button>
                  ))}
                </div>
              ) : null}

              {sendError !== null ? (
                <div
                  style={{
                    border: '1px solid #ff5247',
                    color: '#ff5247',
                    padding: 8,
                    fontSize: 11,
                  }}
                >
                  {sendError}
                </div>
              ) : null}

              {sendStep === 'form' ? (
                (() => {
                  const trimmedRecipient = sendRecipient.trim();
                  const recipientCheck =
                    trimmedRecipient.length > 0
                      ? validateAddress(sendChain, trimmedRecipient)
                      : null;
                  const maxDecimals = chainMeta[sendChain].decimals;
                  const amountOk = isPositiveDecimalAmount(sendAmount, maxDecimals);
                  const memoBytes = new TextEncoder().encode(sendMemo.trim()).length;
                  const memoOk = sendChain !== 'stx' || memoBytes <= 34;
                  const canReview =
                    recipientCheck?.valid === true && amountOk && memoOk && !sendBusy;

                  return (
                    <>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={styles.muted} htmlFor="send-recipient">
                          Recipient Address ({sendChain.toUpperCase()})
                        </label>
                        <input
                          id="send-recipient"
                          style={styles.input}
                          placeholder={sendRecipientPlaceholder(sendChain)}
                          value={sendRecipient}
                          onChange={(e) => {
                            setSendRecipient(e.target.value);
                            setSendError(null);
                          }}
                        />
                        {recipientCheck !== null && !recipientCheck.valid ? (
                          <div style={{ color: '#ff5247', fontSize: 11 }}>
                            {recipientCheck.error}
                          </div>
                        ) : null}
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <label style={styles.muted} htmlFor="send-amount">
                          Amount ({sendChain.toUpperCase()})
                        </label>
                        <input
                          id="send-amount"
                          style={styles.input}
                          inputMode="decimal"
                          placeholder={sendAmountPlaceholder(sendChain)}
                          value={sendAmount}
                          onChange={(e) => {
                            setSendAmount(e.target.value);
                            setSendError(null);
                          }}
                        />
                      </div>

                      {sendChain === 'btc' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div style={styles.muted}>Network Fee Tier</div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {BTC_FEE_TIERS.map((tier) => (
                              <button
                                key={tier}
                                style={{
                                  ...(sendFeeTier === tier
                                    ? styles.primaryBtn
                                    : styles.secondaryBtn),
                                  flex: 1,
                                }}
                                onClick={() => setSendFeeTier(tier)}
                              >
                                {tier}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {sendChain === 'stx' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <label style={styles.muted} htmlFor="send-memo">
                            Memo (optional, {memoBytes}/34 bytes)
                          </label>
                          <input
                            id="send-memo"
                            style={styles.input}
                            placeholder="Optional Stacks memo"
                            value={sendMemo}
                            onChange={(e) => {
                              setSendMemo(e.target.value);
                              setSendError(null);
                            }}
                          />
                          {!memoOk ? (
                            <div style={{ color: '#ff5247', fontSize: 11 }}>
                              Memo cannot exceed 34 bytes
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      <button
                        style={styles.primaryBtn}
                        disabled={!canReview || sendEstimating}
                        onClick={() => void handleReviewTransfer()}
                      >
                        {sendEstimating ? 'Estimating Fee…' : 'Review Transfer'}
                      </button>
                    </>
                  );
                })()
              ) : sendStep === 'confirm' ? (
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
                    <div>
                      <span style={styles.muted}>From: </span>
                      <span>{truncateMiddle(snapshot.accounts[sendChain].address)}</span>
                    </div>
                    <div style={{ wordBreak: 'break-all' }}>
                      <span style={styles.muted}>To: </span>
                      <span>{sendRecipient.trim()}</span>
                    </div>
                    <div>
                      <span style={styles.muted}>Amount: </span>
                      <span style={{ fontWeight: 700 }}>
                        {sendAmount.trim()} {sendChain.toUpperCase()}
                      </span>
                    </div>
                    {sendChain === 'btc' ? (
                      <div>
                        <span style={styles.muted}>Fee Tier: </span>
                        <span style={{ textTransform: 'uppercase' }}>{sendFeeTier}</span>
                      </div>
                    ) : null}
                    {sendChain === 'stx' && sendMemo.trim().length > 0 ? (
                      <div>
                        <span style={styles.muted}>Memo: </span>
                        <span>{sendMemo.trim()}</span>
                      </div>
                    ) : null}
                    {sendFeePreview !== null ? (
                      <>
                        <div>
                          <span style={styles.muted}>Est. Network Fee: </span>
                          <span>{sendFeePreview.feeLabel}</span>
                        </div>
                        <div>
                          <span style={styles.muted}>Est. Total Debit: </span>
                          <span style={{ fontWeight: 700 }}>{sendFeePreview.totalDebitLabel}</span>
                        </div>
                      </>
                    ) : null}
                  </div>
                  <div style={styles.muted}>
                    Transactions are irreversible. Signing happens locally in the background service
                    worker; private keys never leave the vault.
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      style={{ ...styles.secondaryBtn, flex: 1 }}
                      disabled={sendBusy}
                      onClick={() => {
                        setSendError(null);
                        setSendFeePreview(null);
                        setSendStep('form');
                      }}
                    >
                      Back
                    </button>
                    <button
                      style={{ ...styles.primaryBtn, flex: 1 }}
                      disabled={sendBusy || sendFeePreview === null}
                      onClick={() => void handleConfirmSend()}
                    >
                      {sendBusy ? 'Broadcasting…' : 'Confirm & Send'}
                    </button>
                  </div>
                </>
              ) : sendResult !== null ? (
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
                      {sendResult.chain.toUpperCase()} Transaction Broadcast
                    </div>
                    <div>
                      <span style={styles.muted}>Network Fee: </span>
                      <span>{sendResult.feeLabel}</span>
                    </div>
                    <div style={{ wordBreak: 'break-all' }}>
                      <div style={styles.muted}>TxID</div>
                      <div>{sendResult.txid}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      style={{ ...styles.primaryBtn, flex: 1 }}
                      onClick={() => handleCopyTxid(sendResult.txid)}
                    >
                      {copiedTxid ? 'Copied TxID' : 'Copy TxID'}
                    </button>
                    <button
                      style={{ ...styles.secondaryBtn, flex: 1 }}
                      onClick={() => resetSendForm()}
                    >
                      Send Another
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}

          {tab === 'approvals' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {snapshot.pendingApprovals.length === 0 ? (
                <div style={styles.card}>
                  <div style={styles.muted}>No pending dapp connection or signing requests.</div>
                </div>
              ) : (
                snapshot.pendingApprovals.map((req) => (
                  <div key={req.id} style={{ ...styles.card, borderColor: '#f5a623' }}>
                    <div style={{ fontSize: 11, color: '#00d68f' }}>
                      Verified origin: {req.origin}
                    </div>
                    <div style={{ fontWeight: 600 }}>
                      {req.chain.toUpperCase()} · {req.summary}
                    </div>
                    <pre
                      style={{
                        background: '#000',
                        border: '1px solid rgba(255,255,255,0.1)',
                        padding: 8,
                        fontSize: 11,
                        margin: 0,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-all',
                      }}
                    >
                      {req.payloadDisplay}
                    </pre>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        style={{ ...styles.dangerBtn, flex: 1 }}
                        onClick={() => void handleResolve(req.id, false)}
                      >
                        Reject
                      </button>
                      <button
                        style={{ ...styles.primaryBtn, flex: 1 }}
                        onClick={() => void handleResolve(req.id, true)}
                      >
                        Approve
                      </button>
                    </div>
                  </div>
                ))
              )}

              {snapshot.approvedOrigins.length > 0 ? (
                <div style={styles.card}>
                  <div style={{ fontWeight: 600, fontSize: 12 }}>Connected sites</div>
                  {snapshot.approvedOrigins.map((origin) => (
                    <div
                      key={origin}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span style={{ fontSize: 11 }}>{origin}</span>
                      <button
                        style={styles.secondaryBtn}
                        onClick={() =>
                          void sendPopupCommand<{ state: PopupStateSnapshot }>('revokeOrigin', {
                            origin,
                          }).then((r) => setSnapshot(r.state))
                        }
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === 'activity' && snapshot.accounts !== null ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {(['all', ...CHAIN_ORDER] as const).map((choice) => (
                    <button
                      key={choice}
                      style={{
                        ...(activityFilter === choice ? styles.primaryBtn : styles.secondaryBtn),
                        padding: '4px 7px',
                        fontSize: 10,
                      }}
                      onClick={() => setActivityFilter(choice)}
                    >
                      {choice.toUpperCase()}
                    </button>
                  ))}
                </div>
                <button
                  style={{ ...styles.secondaryBtn, padding: '4px 8px', fontSize: 10 }}
                  disabled={activityLoading}
                  onClick={() => {
                    if (snapshot.accounts !== null) {
                      void loadActivity(snapshot.accounts);
                    }
                  }}
                >
                  {activityLoading ? '…' : 'Refresh'}
                </button>
              </div>

              {activityError !== null ? (
                <div
                  style={{ ...styles.card, borderColor: '#ff5247', color: '#ff5247', fontSize: 11 }}
                >
                  {activityError}
                </div>
              ) : null}

              {activityLoading && activity.length === 0 ? (
                <div style={{ ...styles.card, ...styles.muted }}>Loading recent activity…</div>
              ) : (
                (() => {
                  const visible = filterExtensionActivity(activity, activityFilter);
                  if (visible.length === 0 && activityError === null) {
                    return (
                      <div style={{ ...styles.card, ...styles.muted }}>
                        No recent transactions found for this filter.
                      </div>
                    );
                  }
                  return visible.map((tx) => {
                    const row = formatExtensionActivityRow(tx);
                    const explorer = getExplorerUrl(tx.chain, 'tx', tx.hash);
                    return (
                      <div key={row.key} style={styles.card}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span
                              style={{
                                width: 7,
                                height: 7,
                                background: CHAIN_COLORS[row.chain],
                                display: 'inline-block',
                              }}
                            />
                            <span style={{ fontWeight: 600, fontSize: 12 }}>
                              {row.directionLabel}
                            </span>
                          </div>
                          <span
                            style={{ color: row.directionColor, fontWeight: 600, fontSize: 12 }}
                          >
                            {row.amountDisplay}
                          </span>
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            ...styles.muted,
                          }}
                        >
                          <span>
                            {tx.confirmed ? 'Confirmed' : 'Pending'} ·{' '}
                            {new Date(tx.timestamp).toLocaleDateString()}
                          </span>
                          <a
                            href={explorer}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: '#00d68f', textDecoration: 'underline' }}
                          >
                            {truncateMiddle(tx.hash)}
                          </a>
                        </div>
                      </div>
                    );
                  });
                })()
              )}
            </div>
          ) : null}

          {tab === 'backup' ? (
            <div style={styles.card}>
              <div style={{ fontWeight: 600 }}>Recovery Phrase Backup</div>
              {revealedMnemonic !== null ? (
                <>
                  <div style={styles.muted}>
                    Write these words down offline. Anyone with them controls your BTC, STX, ETH,
                    SOL, SUI, and Hyperliquid accounts.
                  </div>
                  <div
                    style={{
                      background: '#000',
                      border: '1px solid #f5a623',
                      padding: 10,
                      lineHeight: 1.6,
                    }}
                  >
                    {revealedMnemonic}
                  </div>
                  <button style={styles.secondaryBtn} onClick={() => setRevealedMnemonic(null)}>
                    Hide phrase
                  </button>
                </>
              ) : (
                <>
                  <div style={styles.muted}>
                    Re-enter your vault password to reveal your phrase.
                  </div>
                  <input
                    type="password"
                    style={styles.input}
                    placeholder="Vault password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    style={styles.primaryBtn}
                    disabled={password.length === 0}
                    onClick={() => void handleReveal()}
                  >
                    Reveal recovery phrase
                  </button>
                </>
              )}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
