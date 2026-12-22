import { chainMeta, type Transaction } from '@stackr/models';
import { fetchBalance, fetchTransactions } from '@stackr/services';
import type { DerivedAccount, SignerChain } from '@stackr/signer';
import encodeQR from 'qr';
import { useCallback, useEffect, useRef, useState } from 'react';

import { getChromeApi } from '../chrome-types.js';
import {
  CreateWalletResultSchema,
  MnemonicResultSchema,
  PopupStateSchema,
  SendOutcomeViewSchema,
  SendQuoteViewSchema,
  StateResultSchema,
  type PopupStateSnapshot,
} from '../messages.js';
import { PENDING_STORAGE_KEY } from '../storage-keys.js';
import { ExtensionActivityPanel } from './activity-panel.js';
import { mergeChainActivity, type ActivityFilter } from './activity-view.js';
import { ApprovalsPanel } from './approvals-panel.js';
import { BuyLink } from './buy-link.js';
import { errorMessage, sendPopupCommand } from './popup-client.js';
import { SendPanel, type SendCommands } from './send-panel.js';
import { CHAIN_COLORS, styles, truncateMiddle } from './styles.js';

const CHAIN_ORDER: readonly SignerChain[] = ['btc', 'stx', 'eth', 'sol', 'sui'];

type Tab = 'accounts' | 'activity' | 'send' | 'approvals' | 'backup';

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'accounts', label: 'Accounts' },
  { id: 'activity', label: 'Activity' },
  { id: 'send', label: 'Send' },
  { id: 'approvals', label: 'Requests' },
  { id: 'backup', label: 'Backup' },
];

const sendCommands: SendCommands = {
  quote: (command) => sendPopupCommand(command, SendQuoteViewSchema),
  confirm: (command) => sendPopupCommand(command, SendOutcomeViewSchema),
  rebroadcast: (command) => sendPopupCommand(command, SendOutcomeViewSchema),
};

type Accounts = NonNullable<PopupStateSnapshot['accounts']>;

function addressesOf(accounts: Accounts): Record<SignerChain, string> {
  return {
    btc: accounts.btc.address,
    stx: accounts.stx.address,
    eth: accounts.eth.address,
    sol: accounts.sol.address,
    sui: accounts.sui.address,
  };
}

export function App() {
  const [snapshot, setSnapshot] = useState<PopupStateSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('accounts');
  const [activity, setActivity] = useState<Transaction[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityFailedChains, setActivityFailedChains] = useState<SignerChain[]>([]);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [revealedMnemonic, setRevealedMnemonic] = useState<string | null>(null);
  const [receiveAccount, setReceiveAccount] = useState<DerivedAccount | null>(null);
  const [copiedChain, setCopiedChain] = useState<string | null>(null);
  const [balances, setBalances] = useState<Partial<Record<SignerChain, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const activityReqIdRef = useRef(0);

  const refresh = useCallback(async () => {
    setLoadError(null);
    try {
      const next = await sendPopupCommand({ type: 'getState' }, PopupStateSchema);
      setSnapshot(next);
      if (next.pendingApprovals.length > 0) {
        setTab('approvals');
      }
    } catch (err) {
      setLoadError(errorMessage(err, 'Could not load wallet state'));
    }
  }, []);

  useEffect(() => {
    void refresh();
    // Requests that arrive while the popup is open show up without a reopen.
    getChromeApi().storage.onChanged?.addListener((changes, areaName) => {
      if (areaName === 'session' && changes[PENDING_STORAGE_KEY] !== undefined) {
        void refresh();
      }
    });
  }, [refresh]);

  const applyUnlockedSnapshot = useCallback((next: PopupStateSnapshot) => {
    setSnapshot(next);
    if (next.pendingApprovals.length > 0) setTab('approvals');
  }, []);

  const refreshBalance = useCallback((chain: SignerChain, address: string) => {
    void fetchBalance(chain, address)
      .then((res) => setBalances((prev) => ({ ...prev, [chain]: res.balance })))
      .catch(() => {
        // Individual chain read failures must not break the popup.
      });
  }, []);

  const accounts = snapshot?.accounts ?? null;

  useEffect(() => {
    if (accounts === null) return;
    for (const chain of CHAIN_ORDER) {
      refreshBalance(chain, accounts[chain].address);
    }
  }, [accounts, refreshBalance]);

  const loadActivity = useCallback(async (current: Accounts) => {
    const reqId = activityReqIdRef.current + 1;
    activityReqIdRef.current = reqId;
    setActivityLoading(true);
    setActivityError(null);
    try {
      const settled = await Promise.allSettled(
        CHAIN_ORDER.map((chain) => fetchTransactions(chain, current[chain].address))
      );
      if (activityReqIdRef.current !== reqId) return;
      const merged = mergeChainActivity(
        CHAIN_ORDER.map((chain, index) => ({
          chain,
          result: settled[index] ?? { status: 'rejected', reason: 'missing' },
        }))
      );
      setActivityFailedChains(merged.failedChains);
      if (merged.failedChains.length === CHAIN_ORDER.length) {
        setActivityError('Could not load recent activity. Check network connectivity and retry.');
        return;
      }
      setActivity(merged.rows);
    } finally {
      if (activityReqIdRef.current === reqId) {
        setActivityLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (tab !== 'activity' || accounts === null) return;
    void loadActivity(accounts);
  }, [tab, accounts, loadActivity]);

  async function runStateCommand(
    command: Parameters<typeof sendPopupCommand>[0],
    fallback: string
  ): Promise<boolean> {
    setError(null);
    try {
      const res = await sendPopupCommand(command, StateResultSchema);
      setSnapshot(res.state);
      return true;
    } catch (err) {
      setError(errorMessage(err, fallback));
      return false;
    }
  }

  async function handleLock() {
    const locked = await runStateCommand({ type: 'lock' }, 'Could not lock the wallet');
    if (!locked) return;
    setRevealedMnemonic(null);
    setReceiveAccount(null);
    setTab('accounts');
  }

  async function handleResolve(id: string, approved: boolean) {
    await runStateCommand(
      { type: 'resolveApproval', id, approved },
      'Could not answer the request'
    );
  }

  async function handleRevoke(origin: string) {
    await runStateCommand({ type: 'revokeOrigin', origin }, 'Could not remove the site');
  }

  function handleCopy(chain: SignerChain, address: string) {
    void navigator.clipboard
      .writeText(address)
      .then(() => {
        setCopiedChain(chain);
        setTimeout(() => setCopiedChain(null), 1500);
      })
      .catch(() => setError('Could not copy to the clipboard'));
  }

  if (snapshot === null) {
    return (
      <div style={styles.shell}>
        {loadError === null ? (
          <div>Loading Stackr Wallet…</div>
        ) : (
          <div style={{ ...styles.card, borderColor: '#ff5247' }}>
            <div role="alert" style={{ color: '#ff5247', fontSize: 12 }}>
              {loadError}
            </div>
            <button style={styles.primaryBtn} onClick={() => void refresh()}>
              Retry
            </button>
          </div>
        )}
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
        <div
          role="alert"
          style={{ ...styles.card, borderColor: '#ff5247', color: '#ff5247', fontSize: 12 }}
        >
          {error}
        </div>
      ) : null}

      <WalletBody
        snapshot={snapshot}
        tab={tab}
        receiveAccount={receiveAccount}
        copiedChain={copiedChain}
        balances={balances}
        revealedMnemonic={revealedMnemonic}
        activity={activity}
        activityFilter={activityFilter}
        activityLoading={activityLoading}
        activityError={activityError}
        activityFailedChains={activityFailedChains}
        onSnapshot={applyUnlockedSnapshot}
        onError={setError}
        onTab={setTab}
        onReceive={setReceiveAccount}
        onCopy={handleCopy}
        onRevealed={setRevealedMnemonic}
        onResolve={(id, approved) => void handleResolve(id, approved)}
        onRevoke={(origin) => void handleRevoke(origin)}
        onActivityFilter={setActivityFilter}
        onActivityRefresh={() => {
          if (snapshot.accounts !== null) void loadActivity(snapshot.accounts);
        }}
        onSent={(chain) => {
          if (snapshot.accounts !== null) refreshBalance(chain, snapshot.accounts[chain].address);
        }}
      />
    </div>
  );
}

interface WalletBodyProps {
  snapshot: PopupStateSnapshot;
  tab: Tab;
  receiveAccount: DerivedAccount | null;
  copiedChain: string | null;
  balances: Partial<Record<SignerChain, string>>;
  revealedMnemonic: string | null;
  activity: Transaction[];
  activityFilter: ActivityFilter;
  activityLoading: boolean;
  activityError: string | null;
  activityFailedChains: SignerChain[];
  onSnapshot: (snapshot: PopupStateSnapshot) => void;
  onError: (message: string | null) => void;
  onTab: (tab: Tab) => void;
  onReceive: (account: DerivedAccount | null) => void;
  onCopy: (chain: SignerChain, address: string) => void;
  onRevealed: (mnemonic: string | null) => void;
  onResolve: (id: string, approved: boolean) => void;
  onRevoke: (origin: string) => void;
  onActivityFilter: (filter: ActivityFilter) => void;
  onActivityRefresh: () => void;
  onSent: (chain: SignerChain) => void;
}

function WalletBody(props: WalletBodyProps) {
  const { snapshot, receiveAccount } = props;
  if (!snapshot.hasVault) {
    return (
      <SetupView
        onSnapshot={props.onSnapshot}
        onError={props.onError}
        onTab={props.onTab}
        onRevealed={props.onRevealed}
      />
    );
  }
  if (!snapshot.unlocked || snapshot.accounts === null) {
    return (
      <UnlockView
        pendingCount={snapshot.pendingApprovals.length}
        onSnapshot={props.onSnapshot}
        onError={props.onError}
      />
    );
  }
  if (receiveAccount !== null) {
    return (
      <ReceiveView
        account={receiveAccount}
        copied={props.copiedChain === receiveAccount.chain}
        onCopy={props.onCopy}
        onBack={() => props.onReceive(null)}
      />
    );
  }
  const accounts = snapshot.accounts;
  return (
    <>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            style={props.tab === id ? styles.primaryBtn : styles.secondaryBtn}
            onClick={() => props.onTab(id)}
          >
            {id === 'approvals' ? `${label} (${snapshot.pendingApprovals.length})` : label}
          </button>
        ))}
      </div>

      {props.tab === 'accounts' ? (
        <AccountsList
          accounts={accounts}
          balances={props.balances}
          copiedChain={props.copiedChain}
          onCopy={props.onCopy}
          onReceive={props.onReceive}
        />
      ) : null}

      {props.tab === 'send' ? (
        <SendPanel
          fromAddresses={addressesOf(accounts)}
          balances={props.balances}
          commands={sendCommands}
          onSent={props.onSent}
        />
      ) : null}

      {props.tab === 'approvals' ? (
        <ApprovalsPanel snapshot={snapshot} onResolve={props.onResolve} onRevoke={props.onRevoke} />
      ) : null}

      {props.tab === 'activity' ? (
        <ExtensionActivityPanel
          activity={props.activity}
          filter={props.activityFilter}
          loading={props.activityLoading}
          error={props.activityError}
          failedChains={props.activityFailedChains}
          onSelectFilter={props.onActivityFilter}
          onRefresh={props.onActivityRefresh}
        />
      ) : null}

      {props.tab === 'backup' ? (
        <BackupView
          revealedMnemonic={props.revealedMnemonic}
          onRevealed={props.onRevealed}
          onError={props.onError}
        />
      ) : null}
    </>
  );
}

interface SetupViewProps {
  onSnapshot: (snapshot: PopupStateSnapshot) => void;
  onError: (message: string | null) => void;
  onTab: (tab: Tab) => void;
  onRevealed: (mnemonic: string | null) => void;
}

function SetupView({ onSnapshot, onError, onTab, onRevealed }: SetupViewProps) {
  const [mode, setMode] = useState<'create' | 'import'>('create');
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit() {
    setBusy(true);
    onError(null);
    try {
      if (mode === 'create') {
        const res = await sendPopupCommand(
          { type: 'createWallet', password },
          CreateWalletResultSchema
        );
        onSnapshot(res.state);
        onRevealed(res.mnemonic);
        onTab('backup');
      } else {
        const res = await sendPopupCommand(
          { type: 'importWallet', password, mnemonic: phrase },
          StateResultSchema
        );
        onSnapshot(res.state);
      }
      setPassword('');
      setPhrase('');
    } catch (err) {
      onError(
        errorMessage(err, mode === 'create' ? 'Could not create wallet' : 'Could not import phrase')
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={styles.card}>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          style={mode === 'create' ? styles.primaryBtn : styles.secondaryBtn}
          onClick={() => setMode('create')}
        >
          Create Wallet
        </button>
        <button
          style={mode === 'import' ? styles.primaryBtn : styles.secondaryBtn}
          onClick={() => setMode('import')}
        >
          Import Phrase
        </button>
      </div>
      <div style={styles.muted}>
        One local BIP-39 phrase for BTC, STX, ETH, SOL, SUI, and Hyperliquid. Encrypted with
        PBKDF2-SHA256 + AES-256-GCM.
      </div>
      {mode === 'import' ? (
        <textarea
          rows={3}
          style={styles.input}
          placeholder="Enter your 12- or 24-word recovery phrase"
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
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
        onClick={() => void handleSubmit()}
      >
        {mode === 'create' ? 'Generate Encrypted Vault' : 'Import & Encrypt Vault'}
      </button>
    </div>
  );
}

interface UnlockViewProps {
  pendingCount: number;
  onSnapshot: (snapshot: PopupStateSnapshot) => void;
  onError: (message: string | null) => void;
}

function UnlockView({ pendingCount, onSnapshot, onError }: UnlockViewProps) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleUnlock() {
    setBusy(true);
    onError(null);
    try {
      const res = await sendPopupCommand({ type: 'unlock', password }, StateResultSchema);
      onSnapshot(res.state);
      setPassword('');
    } catch (err) {
      onError(errorMessage(err, 'Unlock failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={styles.card}>
      <div style={{ fontWeight: 600 }}>Unlock Stackr Wallet</div>
      {pendingCount > 0 ? (
        <div style={styles.muted}>
          A site is waiting for you. Unlock to see{' '}
          {pendingCount === 1 ? 'its request' : 'its requests'}.
        </div>
      ) : null}
      <input
        type="password"
        style={styles.input}
        placeholder="Enter vault password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && password.length > 0 && !busy) void handleUnlock();
        }}
      />
      <button
        style={styles.primaryBtn}
        disabled={busy || password.length === 0}
        onClick={() => void handleUnlock()}
      >
        Unlock
      </button>
    </div>
  );
}

interface ReceiveViewProps {
  account: DerivedAccount;
  copied: boolean;
  onCopy: (chain: SignerChain, address: string) => void;
  onBack: () => void;
}

function ReceiveView({ account, copied, onCopy, onBack }: ReceiveViewProps) {
  const meta = chainMeta[account.chain];
  return (
    <div style={styles.card}>
      <div style={{ fontWeight: 600 }}>
        Receive {meta.name} ({meta.symbol})
      </div>
      <div
        style={{
          background: '#ffffff',
          padding: 12,
          alignSelf: 'center',
          width: 196,
          height: 196,
        }}
        dangerouslySetInnerHTML={{ __html: encodeQR(account.address, 'svg') }}
      />
      <div style={{ fontSize: 11, wordBreak: 'break-all' }}>{account.address}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button style={styles.primaryBtn} onClick={() => onCopy(account.chain, account.address)}>
          {copied ? 'Copied' : 'Copy Address'}
        </button>
        <button style={styles.secondaryBtn} onClick={onBack}>
          Back
        </button>
      </div>
      <BuyLink chain={account.chain} address={account.address} />
    </div>
  );
}

interface AccountsListProps {
  accounts: Accounts;
  balances: Partial<Record<SignerChain, string>>;
  copiedChain: string | null;
  onCopy: (chain: SignerChain, address: string) => void;
  onReceive: (account: DerivedAccount) => void;
}

function AccountsList({ accounts, balances, copiedChain, onCopy, onReceive }: AccountsListProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {CHAIN_ORDER.map((chain) => {
        const acct = accounts[chain];
        const meta = chainMeta[chain];
        const balance = balances[chain];
        return (
          <div key={chain} style={styles.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
                {balance !== undefined ? `${balance} ${meta.symbol}` : '…'}
              </span>
            </div>
            <div style={styles.muted}>{truncateMiddle(acct.address)}</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button style={styles.secondaryBtn} onClick={() => onCopy(chain, acct.address)}>
                {copiedChain === chain ? 'Copied' : 'Copy'}
              </button>
              <button style={styles.secondaryBtn} onClick={() => onReceive(acct)}>
                QR
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface BackupViewProps {
  revealedMnemonic: string | null;
  onRevealed: (mnemonic: string | null) => void;
  onError: (message: string | null) => void;
}

function BackupView({ revealedMnemonic, onRevealed, onError }: BackupViewProps) {
  const [password, setPassword] = useState('');

  async function handleReveal() {
    onError(null);
    try {
      const res = await sendPopupCommand(
        { type: 'revealMnemonic', password },
        MnemonicResultSchema
      );
      onRevealed(res.mnemonic);
      setPassword('');
    } catch (err) {
      onError(errorMessage(err, 'Could not decrypt recovery phrase'));
    }
  }

  return (
    <div style={styles.card}>
      <div style={{ fontWeight: 600 }}>Recovery Phrase Backup</div>
      {revealedMnemonic !== null ? (
        <>
          <div style={styles.muted}>
            Write these words down offline. Anyone with them controls your BTC, STX, ETH, SOL, SUI,
            and Hyperliquid accounts.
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
          <button style={styles.secondaryBtn} onClick={() => onRevealed(null)}>
            Hide phrase
          </button>
        </>
      ) : (
        <>
          <div style={styles.muted}>Re-enter your vault password to reveal your phrase.</div>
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
  );
}
