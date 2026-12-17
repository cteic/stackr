import {
  createSigner,
  generateMnemonic,
  MNEMONIC_STORAGE_KEY,
  validateMnemonic,
  type DerivedAccount,
  type SecureStorage,
  type SignerChain,
} from '@stackr/signer';

import { getChromeApi } from '../chrome-types.js';
import {
  decryptVault,
  EncryptedVaultSchema,
  encryptVault,
  type EncryptedVault,
} from '../vault/crypto.js';
import { saveNewVault, VAULT_LOCAL_KEY } from '../vault/storage.js';
import { createRpcRouter, type PendingApproval } from './rpc-router.js';
import {
  executeExtensionBtcSend,
  executeExtensionEthSend,
  executeExtensionSolSend,
  executeExtensionStxSend,
  executeExtensionSuiSend,
  type BtcFeeTier,
} from './send.js';

const SESSION_MNEMONIC_KEY = 'stackr.session.mnemonic';
const LOCK_ALARM_NAME = 'stackr-auto-lock';
const AUTO_LOCK_MINUTES = 15;

const chromeApi = getChromeApi();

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
let unlocked = false;

async function syncUnlockedState(): Promise<boolean> {
  const current = await sessionStorageAdapter.get(MNEMONIC_STORAGE_KEY);
  unlocked = typeof current === 'string' && current.length > 0;
  return unlocked;
}

function resetAutoLockAlarm(): void {
  void chromeApi.alarms.clear(LOCK_ALARM_NAME).then(() => {
    chromeApi.alarms.create(LOCK_ALARM_NAME, { delayInMinutes: AUTO_LOCK_MINUTES });
  });
}

async function lockVault(): Promise<void> {
  unlocked = false;
  await chromeApi.storage.session.remove(SESSION_MNEMONIC_KEY);
  await chromeApi.alarms.clear(LOCK_ALARM_NAME);
}

chromeApi.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === LOCK_ALARM_NAME) {
    void lockVault();
  }
});

const rpcRouter = createRpcRouter({
  signer,
  isUnlocked: () => unlocked,
  onApprovalQueued: () => {
    void chromeApi.windows?.create({
      url: chromeApi.runtime.getURL('popup.html'),
      type: 'popup',
      width: 390,
      height: 620,
    });
  },
});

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

export interface PopupStateSnapshot {
  hasVault: boolean;
  unlocked: boolean;
  accounts: Record<SignerChain, DerivedAccount> | null;
  pendingApprovals: PendingApproval[];
  approvedOrigins: string[];
}

async function buildPopupState(): Promise<PopupStateSnapshot> {
  await syncUnlockedState();
  const vault = await loadVault();
  return {
    hasVault: vault !== null,
    unlocked,
    accounts: unlocked ? await deriveAllAccounts() : null,
    pendingApprovals: rpcRouter.listPendingApprovals(),
    approvedOrigins: rpcRouter.listApprovedOrigins(),
  };
}

chromeApi.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
  const msg = rawMessage as Record<string, unknown> | null;
  if (msg === null || typeof msg !== 'object' || typeof msg.channel !== 'string') {
    return false;
  }

  // External dapp RPC messages arriving from content scripts
  if (msg.channel === 'stackr:dapp-rpc') {
    const origin =
      sender.origin ?? (typeof sender.url === 'string' ? new URL(sender.url).origin : '');
    const method = typeof msg.method === 'string' ? msg.method : '';

    void syncUnlockedState()
      .then(async () => {
        const result = await rpcRouter.handleRpc({
          origin,
          method,
          params: msg.params,
        });
        sendResponse({ ok: true, result });
      })
      .catch((err: unknown) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Request failed',
        });
      });

    return true;
  }

  // Internal popup commands (strictly verify extension sender id!)
  if (msg.channel === 'stackr:popup' && sender.id === chromeApi.runtime.id) {
    const type = typeof msg.type === 'string' ? msg.type : '';
    void (async () => {
      switch (type) {
        case 'getState':
          return buildPopupState();
        case 'createWallet': {
          const password = typeof msg.password === 'string' ? msg.password : '';
          const mnemonic = generateMnemonic();
          const vault = await encryptVault(mnemonic, password);
          await saveNewVault(chromeApi.storage.local, vault);
          await sessionStorageAdapter.set(MNEMONIC_STORAGE_KEY, mnemonic);
          unlocked = true;
          resetAutoLockAlarm();
          return { state: await buildPopupState(), mnemonic };
        }
        case 'importWallet': {
          const password = typeof msg.password === 'string' ? msg.password : '';
          const rawPhrase = typeof msg.mnemonic === 'string' ? msg.mnemonic : '';
          const phrase = rawPhrase.normalize('NFKD').trim().toLowerCase().replace(/\s+/g, ' ');
          if (!validateMnemonic(phrase)) {
            throw new Error('Invalid BIP-39 recovery phrase');
          }
          const vault = await encryptVault(phrase, password);
          await saveNewVault(chromeApi.storage.local, vault);
          await sessionStorageAdapter.set(MNEMONIC_STORAGE_KEY, phrase);
          unlocked = true;
          resetAutoLockAlarm();
          return { state: await buildPopupState() };
        }
        case 'unlock': {
          const password = typeof msg.password === 'string' ? msg.password : '';
          const vault = await loadVault();
          if (vault === null) throw new Error('No wallet found');
          const mnemonic = await decryptVault(vault, password);
          await sessionStorageAdapter.set(MNEMONIC_STORAGE_KEY, mnemonic);
          unlocked = true;
          resetAutoLockAlarm();
          return { state: await buildPopupState() };
        }
        case 'lock':
          await lockVault();
          return { state: await buildPopupState() };
        case 'revealMnemonic': {
          const password = typeof msg.password === 'string' ? msg.password : '';
          const vault = await loadVault();
          if (vault === null) throw new Error('No wallet found');
          const mnemonic = await decryptVault(vault, password);
          return { mnemonic };
        }
        case 'resolveApproval': {
          const id = typeof msg.id === 'string' ? msg.id : '';
          const approved = msg.approved === true;
          await rpcRouter.resolveApproval(id, approved);
          resetAutoLockAlarm();
          return { state: await buildPopupState() };
        }
        case 'revokeOrigin': {
          const origin = typeof msg.origin === 'string' ? msg.origin : '';
          rpcRouter.revokeOrigin(origin);
          return { state: await buildPopupState() };
        }
        case 'sendBtc': {
          await syncUnlockedState();
          if (!unlocked) {
            throw new Error('Wallet is locked');
          }
          const recipient = typeof msg.recipient === 'string' ? msg.recipient : '';
          const amountText = typeof msg.amountText === 'string' ? msg.amountText : '';
          const rawTier = msg.feeTier;
          const feeTier: BtcFeeTier =
            rawTier === 'slow' || rawTier === 'medium' || rawTier === 'fast' ? rawTier : 'medium';
          const result = await executeExtensionBtcSend({
            signer,
            recipient,
            amountText,
            feeTier,
          });
          resetAutoLockAlarm();
          return result;
        }
        case 'sendStx': {
          await syncUnlockedState();
          if (!unlocked) {
            throw new Error('Wallet is locked');
          }
          const recipient = typeof msg.recipient === 'string' ? msg.recipient : '';
          const amountText = typeof msg.amountText === 'string' ? msg.amountText : '';
          const memo = typeof msg.memo === 'string' ? msg.memo : undefined;
          const result = await executeExtensionStxSend({
            signer,
            recipient,
            amountText,
            memo,
          });
          resetAutoLockAlarm();
          return result;
        }
        case 'sendEth': {
          await syncUnlockedState();
          if (!unlocked) {
            throw new Error('Wallet is locked');
          }
          const recipient = typeof msg.recipient === 'string' ? msg.recipient : '';
          const amountText = typeof msg.amountText === 'string' ? msg.amountText : '';
          const result = await executeExtensionEthSend({
            signer,
            recipient,
            amountText,
          });
          resetAutoLockAlarm();
          return result;
        }
        case 'sendSol': {
          await syncUnlockedState();
          if (!unlocked) {
            throw new Error('Wallet is locked');
          }
          const recipient = typeof msg.recipient === 'string' ? msg.recipient : '';
          const amountText = typeof msg.amountText === 'string' ? msg.amountText : '';
          const result = await executeExtensionSolSend({
            signer,
            recipient,
            amountText,
          });
          resetAutoLockAlarm();
          return result;
        }
        case 'sendSui': {
          await syncUnlockedState();
          if (!unlocked) {
            throw new Error('Wallet is locked');
          }
          const recipient = typeof msg.recipient === 'string' ? msg.recipient : '';
          const amountText = typeof msg.amountText === 'string' ? msg.amountText : '';
          const result = await executeExtensionSuiSend({
            signer,
            recipient,
            amountText,
          });
          resetAutoLockAlarm();
          return result;
        }
        default:
          throw new Error(`Unknown popup action: ${type}`);
      }
    })()
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err: unknown) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Action failed',
        })
      );

    return true;
  }

  return false;
});
