import {
  createSigner,
  generateMnemonic,
  MNEMONIC_STORAGE_KEY,
  validateMnemonic,
  type DerivedAccount,
  type SecureStorage,
  type SignerChain,
  type StackrSigner,
} from '@stackr/signer';

import {
  WALLET_EVENT_CHANNEL,
  type DappRpcResponse,
  type WalletEvent,
  type WalletEventBody,
} from '../bridge-messages.js';
import type { ChromeApi, ChromeMessageSender, ChromeStorageArea } from '../chrome-types.js';
import {
  DappRpcMessageSchema,
  PopupCommandSchema,
  PopupEnvelopeSchema,
  type PopupCommand,
  type PopupStateSnapshot,
} from '../messages.js';
import { ProviderRpcError, RPC_ERROR_CODES, rpcErrorCodeOf } from '../rpc-errors.js';
import {
  decryptVault,
  EncryptedVaultSchema,
  encryptVault,
  type EncryptedVault,
} from '../vault/crypto.js';
import { saveNewVault, VAULT_LOCAL_KEY } from '../vault/storage.js';
import { createApprovalWindowManager } from './approval-window.js';
import { createRpcRouter, type RpcRouter } from './rpc-router.js';
import { createSendService, type SendNetwork, type SendService } from './send.js';
import { createTabRegistry } from './tab-registry.js';

export const SESSION_MNEMONIC_KEY = 'stackr.session.mnemonic';
export const LOCK_ALARM_NAME = 'stackr-auto-lock';
export const AUTO_LOCK_MINUTES = 15;

/**
 * Popup commands that count as the user using the wallet, so they push the
 * auto-lock back. `getState` is not one: the prompt window calls it whenever
 * a site queues a request, and a site must not keep the wallet unlocked.
 */
const ACTIVITY_COMMANDS: ReadonlySet<PopupCommand['type']> = new Set<PopupCommand['type']>([
  'resolveApproval',
  'revokeOrigin',
  'quoteSend',
  'confirmSend',
  'rebroadcastSend',
]);

export interface BackgroundDeps {
  chromeApi: ChromeApi;
  /** Replaces chain network calls for sends (tests). */
  sendNetwork?: Partial<SendNetwork>;
  autoLockMinutes?: number;
}

export interface Background {
  readonly ready: Promise<void>;
  readonly router: RpcRouter;
  readonly signer: StackrSigner;
  readonly sends: SendService;
  handleMessage(
    rawMessage: unknown,
    sender: ChromeMessageSender,
    sendResponse: (response?: unknown) => void
  ): boolean;
  handleAlarm(alarm: { name: string }): void;
}

/**
 * Only the extension's own popup page may use the popup channel. A content
 * script shares the extension id, so the id alone is not enough: its `url`
 * and `origin` are the web page's, never `chrome-extension://<id>/`. The
 * toolbar popup and the prompt window both load `popup.html`.
 */
export function isTrustedPopupSender(sender: ChromeMessageSender, chromeApi: ChromeApi): boolean {
  if (sender.id !== chromeApi.runtime.id) return false;
  if (sender.origin !== `chrome-extension://${chromeApi.runtime.id}`) return false;
  if (typeof sender.url !== 'string') return false;
  const [page] = sender.url.split(/[?#]/);
  return page === chromeApi.runtime.getURL('popup.html');
}

/**
 * Keep an area away from content scripts. Resolves false when the browser
 * cannot, so the caller can stop trusting what the area holds.
 */
async function restrictToExtension(area: ChromeStorageArea): Promise<boolean> {
  if (area.setAccessLevel === undefined) return false;
  try {
    await area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    return true;
  } catch {
    return false;
  }
}

/** Origin of a content script message, as the browser reported it. */
export function dappOriginOf(sender: ChromeMessageSender): string | null {
  if (typeof sender.origin === 'string' && sender.origin.length > 0) return sender.origin;
  if (typeof sender.url !== 'string') return null;
  try {
    return new URL(sender.url).origin;
  } catch {
    return null;
  }
}

function normalizePhrase(raw: string): string {
  return raw.normalize('NFKD').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function createBackground(deps: BackgroundDeps): Background {
  const { chromeApi } = deps;
  const autoLockMinutes = deps.autoLockMinutes ?? AUTO_LOCK_MINUTES;

  const sessionStorageAdapter: SecureStorage = {
    async get(key) {
      if (key !== MNEMONIC_STORAGE_KEY) return null;
      const data = await chromeApi.storage.session.get(SESSION_MNEMONIC_KEY);
      const val = data[SESSION_MNEMONIC_KEY];
      return typeof val === 'string' ? val : null;
    },
    async set(key, value) {
      if (key !== MNEMONIC_STORAGE_KEY) return;
      await chromeApi.storage.session.set({ [SESSION_MNEMONIC_KEY]: value });
    },
    async delete(key) {
      if (key !== MNEMONIC_STORAGE_KEY) return;
      await chromeApi.storage.session.remove(SESSION_MNEMONIC_KEY);
    },
  };

  const signer = createSigner(sessionStorageAdapter);
  const tabRegistry = createTabRegistry(chromeApi.storage.session);
  // Web pages can read and write local storage until this applies. If it
  // cannot, grants in local storage may have been written by a page.
  const localRestricted = restrictToExtension(chromeApi.storage.local);

  async function isUnlocked(): Promise<boolean> {
    const current = await sessionStorageAdapter.get(MNEMONIC_STORAGE_KEY);
    return typeof current === 'string' && current.length > 0;
  }

  const sends = createSendService({
    signer,
    network: deps.sendNetwork,
    retryStorage: chromeApi.storage.session,
  });

  const approvalWindow = createApprovalWindowManager(chromeApi, () => {
    void router.rejectAllPending(
      new ProviderRpcError(RPC_ERROR_CODES.userRejected, 'User closed the request window')
    );
  });

  /** Tell the open tabs of one site, and no other, about a wallet event. */
  async function notifySite(origin: string, body: WalletEventBody): Promise<void> {
    const tabs = chromeApi.tabs;
    if (tabs === undefined) return;
    const message: WalletEvent = { ...body, channel: WALLET_EVENT_CHANNEL, origin };
    const tabIds = await tabRegistry.tabsFor(origin);
    await Promise.all(
      tabIds.map((tabId) =>
        tabs.sendMessage(tabId, message).catch(() => tabRegistry.forget(origin, tabId))
      )
    );
  }

  const router: RpcRouter = createRpcRouter({
    signer,
    isUnlocked,
    storage: { local: chromeApi.storage.local, session: chromeApi.storage.session },
    trustStoredGrants: localRestricted,
    btcIndexer: deps.sendNetwork?.btcIndexer,
    onGrantsRemoved: (origin, chains) => {
      void notifySite(origin, { event: 'grantsRemoved', chains });
    },
    onApprovalQueued: () => {
      void approvalWindow.open();
    },
    onQueueChanged: (remaining) => {
      if (remaining === 0) void approvalWindow.close();
    },
  });

  async function start(): Promise<void> {
    // The mnemonic sits in session storage while unlocked: keep it away from
    // content scripts, which Chrome would otherwise let read the session area.
    await chromeApi.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
    await localRestricted;
    await router.ready;
    await approvalWindow.closeStale();
  }

  const ready = start();

  async function resetAutoLockAlarm(): Promise<void> {
    await chromeApi.alarms.clear(LOCK_ALARM_NAME);
    chromeApi.alarms.create(LOCK_ALARM_NAME, { delayInMinutes: autoLockMinutes });
  }

  async function lockVault(): Promise<void> {
    await chromeApi.storage.session.remove(SESSION_MNEMONIC_KEY);
    await chromeApi.alarms.clear(LOCK_ALARM_NAME);
    await sends.clear();
    await router.rejectAllPending(
      new ProviderRpcError(RPC_ERROR_CODES.unauthorized, 'Stackr Wallet was locked')
    );
    await Promise.all(
      router.listApprovedOrigins().map(({ origin }) => notifySite(origin, { event: 'locked' }))
    );
  }

  async function loadVault(): Promise<EncryptedVault | null> {
    const stored = await chromeApi.storage.local.get(VAULT_LOCAL_KEY);
    const raw = stored[VAULT_LOCAL_KEY];
    if (raw === undefined) return null;
    const parsed = EncryptedVaultSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  async function deriveAllAccounts(): Promise<Record<SignerChain, DerivedAccount>> {
    const [btc, stx, eth, sol, sui] = await Promise.all([
      signer.getAccount('btc', 0),
      signer.getAccount('stx', 0),
      signer.getAccount('eth', 0),
      signer.getAccount('sol', 0),
      signer.getAccount('sui', 0),
    ]);
    return { btc, stx, eth, sol, sui };
  }

  async function buildPopupState(): Promise<PopupStateSnapshot> {
    const unlocked = await isUnlocked();
    const vault = await loadVault();
    return {
      hasVault: vault !== null,
      unlocked,
      accounts: unlocked ? await deriveAllAccounts() : null,
      pendingApprovals: router.listPendingApprovals(),
      approvedOrigins: router.listApprovedOrigins(),
    };
  }

  async function startSession(mnemonic: string): Promise<void> {
    await sends.clear();
    await sessionStorageAdapter.set(MNEMONIC_STORAGE_KEY, mnemonic);
    await resetAutoLockAlarm();
  }

  async function requireUnlocked(): Promise<void> {
    if (!(await isUnlocked())) throw new Error('Wallet is locked');
  }

  async function runPopupCommand(command: PopupCommand): Promise<unknown> {
    if (ACTIVITY_COMMANDS.has(command.type) && (await isUnlocked())) {
      await resetAutoLockAlarm();
    }
    switch (command.type) {
      case 'getState':
        return buildPopupState();
      case 'createWallet': {
        const mnemonic = generateMnemonic();
        const vault = await encryptVault(mnemonic, command.password);
        await saveNewVault(chromeApi.storage.local, vault);
        await startSession(mnemonic);
        return { state: await buildPopupState(), mnemonic };
      }
      case 'importWallet': {
        const phrase = normalizePhrase(command.mnemonic);
        if (!validateMnemonic(phrase)) {
          throw new Error('Invalid BIP-39 recovery phrase');
        }
        const vault = await encryptVault(phrase, command.password);
        await saveNewVault(chromeApi.storage.local, vault);
        await startSession(phrase);
        return { state: await buildPopupState() };
      }
      case 'unlock': {
        const vault = await loadVault();
        if (vault === null) throw new Error('No wallet found');
        const mnemonic = await decryptVault(vault, command.password);
        await startSession(mnemonic);
        return { state: await buildPopupState() };
      }
      case 'lock':
        await lockVault();
        return { state: await buildPopupState() };
      case 'revealMnemonic': {
        const vault = await loadVault();
        if (vault === null) throw new Error('No wallet found');
        const mnemonic = await decryptVault(vault, command.password);
        return { mnemonic };
      }
      case 'resolveApproval':
        await router.resolveApproval(command.id, command.approved);
        return { state: await buildPopupState() };
      case 'revokeOrigin':
        await router.revokeOrigin(command.origin);
        return { state: await buildPopupState() };
      case 'quoteSend':
        await requireUnlocked();
        return sends.quote({
          chain: command.chain,
          recipient: command.recipient,
          amountText: command.amountText,
          feeTier: command.feeTier,
          memo: command.memo,
          max: command.max,
        });
      case 'confirmSend':
        await requireUnlocked();
        return sends.confirm(command.quoteId, {
          acknowledgeHeuristic: command.acknowledgeHeuristic,
        });
      case 'rebroadcastSend':
        await requireUnlocked();
        return sends.rebroadcast(command.retryId);
    }
  }

  function handleDappRpc(
    method: string,
    params: unknown,
    sender: ChromeMessageSender,
    sendResponse: (response: DappRpcResponse) => void
  ): void {
    const origin = dappOriginOf(sender);
    if (origin === null) {
      sendResponse({
        ok: false,
        error: 'Rejected RPC request from an unverified origin',
        code: RPC_ERROR_CODES.unauthorized,
      });
      return;
    }
    const tabId = sender.tab?.id;
    if (tabId !== undefined) void tabRegistry.remember(origin, tabId);
    void ready
      .then(() => router.handleRpc({ origin, method, params }))
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err: unknown) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Request failed',
          code: rpcErrorCodeOf(err),
        })
      );
  }

  return {
    ready,
    router,
    signer,
    sends,
    handleMessage(rawMessage, sender, sendResponse) {
      const dapp = DappRpcMessageSchema.safeParse(rawMessage);
      if (dapp.success) {
        // Only our own content scripts, running in a tab, speak for a page.
        if (sender.id !== chromeApi.runtime.id || sender.tab === undefined) return false;
        handleDappRpc(dapp.data.method, dapp.data.params, sender, sendResponse);
        return true;
      }

      if (!PopupEnvelopeSchema.safeParse(rawMessage).success) return false;
      if (!isTrustedPopupSender(sender, chromeApi)) {
        sendResponse({ ok: false, error: 'Popup commands are only accepted from Stackr Wallet' });
        return false;
      }
      const command = PopupCommandSchema.safeParse(rawMessage);
      if (!command.success) {
        sendResponse({ ok: false, error: 'Unknown or malformed popup command' });
        return false;
      }
      void ready
        .then(() => runPopupCommand(command.data))
        .then((data) => sendResponse({ ok: true, data }))
        .catch((err: unknown) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : 'Action failed',
          })
        );
      return true;
    },
    handleAlarm(alarm) {
      if (alarm.name === LOCK_ALARM_NAME) {
        void lockVault();
      }
    },
  };
}
