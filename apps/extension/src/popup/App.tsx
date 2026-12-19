import { chainMeta } from '@stackr/models';
import { fetchBalance } from '@stackr/services';
import type { DerivedAccount, SignerChain } from '@stackr/signer';
import encodeQR from 'qr';
import { useCallback, useEffect, useState } from 'react';

import type { PopupStateSnapshot } from '../background/index.js';
import { getChromeApi } from '../chrome-types.js';

const CHAIN_ORDER: readonly SignerChain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];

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
  const [tab, setTab] = useState<'accounts' | 'approvals' | 'backup'>('accounts');
  const [setupMode, setSetupMode] = useState<'create' | 'import'>('create');
  const [password, setPassword] = useState('');
  const [mnemonicInput, setMnemonicInput] = useState('');
  const [revealedMnemonic, setRevealedMnemonic] = useState<string | null>(null);
  const [receiveAccount, setReceiveAccount] = useState<DerivedAccount | null>(null);
  const [copiedChain, setCopiedChain] = useState<string | null>(null);
  const [balances, setBalances] = useState<Partial<Record<SignerChain, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              style={tab === 'accounts' ? styles.primaryBtn : styles.secondaryBtn}
              onClick={() => setTab('accounts')}
            >
              Accounts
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
