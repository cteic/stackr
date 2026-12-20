import { describe, expect, it, vi } from 'vitest';

import type { ChromeMessageSender } from '../chrome-types.js';
import { GRANTS_STORAGE_KEY } from '../grants.js';
import { PopupStateSchema, StateResultSchema } from '../messages.js';
import { PENDING_STORAGE_KEY } from '../storage-keys.js';
import {
  contentScriptSender,
  createFakeBrowser,
  EXTENSION_ID,
  POPUP_SENDER,
  type FakeBrowser,
} from '../test-support/fake-chrome.js';
import { VAULT_LOCAL_KEY } from '../vault/storage.js';
import {
  createBackground,
  isTrustedPopupSender,
  LOCK_ALARM_NAME,
  SESSION_MNEMONIC_KEY,
  type Background,
} from './handler.js';

const PASSWORD = 'correct-horse-99';
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const DAPP = 'https://dapp.example';

function call(
  background: Background,
  message: unknown,
  sender: ChromeMessageSender
): Promise<unknown> {
  return new Promise((resolve) => {
    const async = background.handleMessage(message, sender, resolve);
    if (!async) resolve(undefined);
  });
}

async function popup(background: Background, command: Record<string, unknown>): Promise<unknown> {
  return call(background, { channel: 'stackr:popup', ...command }, POPUP_SENDER);
}

async function popupOk(background: Background, command: Record<string, unknown>) {
  const res = await popup(background, command);
  if (typeof res !== 'object' || res === null || !('ok' in res) || res.ok !== true) {
    throw new Error(`Popup command failed: ${JSON.stringify(res)}`);
  }
  return 'data' in res ? res.data : undefined;
}

async function state(background: Background) {
  return PopupStateSchema.parse(await popupOk(background, { type: 'getState' }));
}

function dapp(background: Background, method: string, params?: unknown, origin = DAPP, tabId = 7) {
  return call(
    background,
    { channel: 'stackr:dapp-rpc', method, params },
    contentScriptSender(origin, tabId)
  );
}

async function connectEth(background: Background, origin = DAPP, tabId = 7) {
  const connect = dapp(background, 'eth_requestAccounts', undefined, origin, tabId);
  const [request] = await waitForPending(background);
  await popupOk(background, { type: 'resolveApproval', id: request?.id ?? '', approved: true });
  expect(await connect).toMatchObject({ ok: true });
}

async function startUnlocked(browser: FakeBrowser = createFakeBrowser()) {
  const background = createBackground({ chromeApi: browser.api() });
  await background.ready;
  await popupOk(background, { type: 'importWallet', password: PASSWORD, mnemonic: TEST_MNEMONIC });
  return { browser, background };
}

async function waitForPending(background: Background, count = 1) {
  return vi.waitUntil(async () => {
    const snapshot = await state(background);
    return snapshot.pendingApprovals.length >= count ? snapshot.pendingApprovals : undefined;
  });
}

describe('background popup channel', () => {
  it('rejects a content script on the popup channel even though it shares the extension id', async () => {
    const { background, browser } = await startUnlocked();
    const sender = contentScriptSender('https://evil.example');
    expect(sender.id).toBe(EXTENSION_ID);
    expect(isTrustedPopupSender(sender, browser.api())).toBe(false);

    for (const command of [
      { type: 'getState' },
      { type: 'revealMnemonic', password: PASSWORD },
      { type: 'resolveApproval', id: 'req-1', approved: true },
      { type: 'quoteSend', chain: 'btc', recipient: 'x', amountText: '1' },
    ]) {
      const res = await call(background, { channel: 'stackr:popup', ...command }, sender);
      expect(res).toEqual({
        ok: false,
        error: 'Popup commands are only accepted from Stackr Wallet',
      });
    }
  });

  it('rejects a sender with a foreign id or a non-extension url', () => {
    const api = createFakeBrowser().api();
    expect(isTrustedPopupSender(POPUP_SENDER, api)).toBe(true);
    expect(isTrustedPopupSender({ ...POPUP_SENDER, id: 'other' }, api)).toBe(false);
    expect(isTrustedPopupSender({ id: EXTENSION_ID }, api)).toBe(false);
    expect(isTrustedPopupSender({ ...POPUP_SENDER, origin: 'https://evil.example' }, api)).toBe(
      false
    );
  });

  it('accepts only the popup page, with its origin, as a popup sender', () => {
    const api = createFakeBrowser().api();
    const base = `chrome-extension://${EXTENSION_ID}/`;
    expect(isTrustedPopupSender({ ...POPUP_SENDER, url: `${base}popup.html?prompt=1` }, api)).toBe(
      true
    );
    expect(isTrustedPopupSender({ ...POPUP_SENDER, url: `${base}inpage.js` }, api)).toBe(false);
    expect(isTrustedPopupSender({ id: EXTENSION_ID, url: `${base}popup.html` }, api)).toBe(false);
  });

  it('rejects a dapp message whose sender url cannot be parsed', async () => {
    const { background } = await startUnlocked();
    const res = await call(
      background,
      { channel: 'stackr:dapp-rpc', method: 'eth_requestAccounts' },
      { id: EXTENSION_ID, url: 'not a url', tab: { id: 1 } }
    );
    expect(res).toMatchObject({ ok: false, code: 4100 });
  });

  it('creates, locks, unlocks and refuses a wrong password', async () => {
    const browser = createFakeBrowser();
    const background = createBackground({ chromeApi: browser.api() });
    await background.ready;

    expect(await state(background)).toMatchObject({ hasVault: false, unlocked: false });
    const created = await popupOk(background, { type: 'createWallet', password: PASSWORD });
    expect(created).toMatchObject({ state: { hasVault: true, unlocked: true } });
    expect(browser.alarms.has(LOCK_ALARM_NAME)).toBe(true);

    await popupOk(background, { type: 'lock' });
    expect(browser.session.data.has(SESSION_MNEMONIC_KEY)).toBe(false);
    expect(await state(background)).toMatchObject({ unlocked: false, accounts: null });

    expect(await popup(background, { type: 'unlock', password: 'wrong-password' })).toEqual({
      ok: false,
      error: 'Incorrect vault password',
    });
    const unlocked = StateResultSchema.parse(
      await popupOk(background, { type: 'unlock', password: PASSWORD })
    );
    expect(unlocked.state.unlocked).toBe(true);
  });

  it('imports a phrase and refuses to overwrite an existing vault', async () => {
    const { background, browser } = await startUnlocked();
    const stored = browser.local.data.get(VAULT_LOCAL_KEY);

    expect(await popup(background, { type: 'createWallet', password: PASSWORD })).toEqual({
      ok: false,
      error: 'A wallet already exists on this browser. Unlock it instead.',
    });
    expect(browser.local.data.get(VAULT_LOCAL_KEY)).toEqual(stored);

    const revealed = await popupOk(background, { type: 'revealMnemonic', password: PASSWORD });
    expect(revealed).toEqual({ mnemonic: TEST_MNEMONIC });
  });

  it('locks when the auto-lock alarm fires, and only user actions push the alarm back', async () => {
    const browser = createFakeBrowser();
    const api = browser.api();
    const background = createBackground({ chromeApi: api });
    await background.ready;
    await popupOk(background, {
      type: 'importWallet',
      password: PASSWORD,
      mnemonic: TEST_MNEMONIC,
    });

    // The prompt window reads state whenever a site queues a request: that
    // must not keep the wallet unlocked.
    browser.alarms.delete(LOCK_ALARM_NAME);
    await state(background);
    expect(browser.alarms.has(LOCK_ALARM_NAME)).toBe(false);

    await popupOk(background, { type: 'revokeOrigin', origin: DAPP });
    expect(browser.alarms.has(LOCK_ALARM_NAME)).toBe(true);

    background.handleAlarm({ name: LOCK_ALARM_NAME });
    await vi.waitUntil(() => !browser.session.data.has(SESSION_MNEMONIC_KEY));
    expect((await state(background)).unlocked).toBe(false);
  });
});

describe('background storage and site events', () => {
  it('keeps local storage away from web pages at start', async () => {
    const browser = createFakeBrowser();
    const background = createBackground({ chromeApi: browser.api() });
    await background.ready;
    expect(browser.local.access.level).toBe('TRUSTED_CONTEXTS');
    expect(browser.session.access.level).toBe('TRUSTED_CONTEXTS');
  });

  it('ignores stored grants when local storage cannot be kept from web pages', async () => {
    const browser = createFakeBrowser();
    browser.local.data.set(GRANTS_STORAGE_KEY, { [DAPP]: ['eth'] });
    browser.local.access.failWith = new Error('not supported');
    const background = createBackground({ chromeApi: browser.api() });
    await background.ready;
    expect((await state(background)).approvedOrigins).toEqual([]);
  });

  it('loads only stored grants for valid site origins and known chains', async () => {
    const browser = createFakeBrowser();
    browser.local.data.set(GRANTS_STORAGE_KEY, {
      [DAPP]: ['eth', 'eth', 'sol'],
      'http://evil.example': ['eth'],
      'javascript:alert(1)': ['eth'],
      'https://path.example/app': ['eth'],
      'HTTPS://upper.example': ['eth'],
      'https://bad-chain.example': ['eth', 'doge'],
      'https://empty.example': [],
    });
    const background = createBackground({ chromeApi: browser.api() });
    await background.ready;
    expect((await state(background)).approvedOrigins).toEqual([
      { origin: DAPP, chains: ['eth', 'sol'] },
    ]);
  });

  it("tells only the revoked site's tabs that it lost its grant", async () => {
    const { background, browser } = await startUnlocked();
    await connectEth(background, DAPP, 7);
    await dapp(background, 'eth_accounts', undefined, 'https://other.example', 8);
    await dapp(background, 'eth_accounts', undefined, DAPP, 9);
    browser.closedTabs.add(9);

    await popupOk(background, { type: 'revokeOrigin', origin: DAPP });
    await vi.waitUntil(() => browser.tabMessages.length > 0);
    expect(browser.tabMessages).toEqual([
      {
        tabId: 7,
        message: {
          channel: 'stackr:wallet-event',
          origin: DAPP,
          event: 'grantsRemoved',
          chains: ['eth'],
        },
      },
    ]);
  });

  it('tells connected sites when the wallet locks', async () => {
    const { background, browser } = await startUnlocked();
    await connectEth(background, DAPP, 7);
    await popupOk(background, { type: 'lock' });
    expect(browser.tabMessages).toEqual([
      { tabId: 7, message: { channel: 'stackr:wallet-event', origin: DAPP, event: 'locked' } },
    ]);
  });
});

describe('background dapp grants', () => {
  it('returns [] from eth_accounts while locked or not connected', async () => {
    const { background } = await startUnlocked();
    expect(await dapp(background, 'eth_accounts')).toEqual({ ok: true, result: [] });
    expect(await dapp(background, 'personal_sign', ['0x68656c6c6f', '0x0'])).toMatchObject({
      ok: false,
      code: 4100,
    });
  });

  it('keeps grants and drops stale requests across a worker restart', async () => {
    const { background, browser } = await startUnlocked();
    const connect = dapp(background, 'eth_requestAccounts');
    const [request] = await waitForPending(background);
    if (request === undefined) throw new Error('expected a connect request');
    await popupOk(background, { type: 'resolveApproval', id: request.id, approved: true });
    expect(await connect).toMatchObject({ ok: true });

    // A second request is left waiting when the worker stops.
    void dapp(background, 'personal_sign', ['0x68656c6c6f', '0x0']);
    void dapp(background, 'sol_connect', undefined, 'https://other.example');
    await waitForPending(background);
    const stale = (await state(background)).pendingApprovals;
    expect(stale.length).toBeGreaterThan(0);
    expect(browser.session.data.has(PENDING_STORAGE_KEY)).toBe(true);

    const restarted = createBackground({ chromeApi: browser.api() });
    await restarted.ready;
    const after = await state(restarted);
    expect(after.pendingApprovals).toEqual([]);
    expect(after.approvedOrigins).toEqual([{ origin: DAPP, chains: ['eth'] }]);
    expect(browser.session.data.has(PENDING_STORAGE_KEY)).toBe(false);

    const accounts = await dapp(restarted, 'eth_accounts');
    expect(accounts).toMatchObject({ ok: true, result: [expect.stringMatching(/^0x/)] });

    const staleId = stale[0]?.id ?? '';
    expect(
      await popup(restarted, { type: 'resolveApproval', id: staleId, approved: true })
    ).toMatchObject({ ok: false, error: expect.stringContaining('no longer waiting') });
  });

  it('grants only the chains a connect asked for', async () => {
    const { background } = await startUnlocked();
    const connect = dapp(background, 'sol_connect');
    const [request] = await waitForPending(background);
    expect(request?.chains).toEqual(['sol']);
    expect(request?.payloadDisplay).toContain('Solana');
    expect(request?.payloadDisplay).not.toContain('Ethereum');
    await popupOk(background, { type: 'resolveApproval', id: request?.id ?? '', approved: true });
    expect(await connect).toMatchObject({ ok: true });

    expect(await dapp(background, 'eth_accounts')).toEqual({ ok: true, result: [] });
    expect(await dapp(background, 'personal_sign', ['0x68656c6c6f', '0x0'])).toMatchObject({
      ok: false,
      code: 4100,
    });
    expect(await dapp(background, 'sol_connect', { onlyIfTrusted: true })).toMatchObject({
      ok: true,
    });
  });

  it('revoking a site rejects its waiting requests and removes the grant', async () => {
    const { background, browser } = await startUnlocked();
    const connect = dapp(background, 'eth_requestAccounts');
    const [request] = await waitForPending(background);
    await popupOk(background, { type: 'resolveApproval', id: request?.id ?? '', approved: true });
    await connect;

    const eth = (await state(background)).accounts?.eth.address ?? '';
    const sign = dapp(background, 'personal_sign', ['0x68656c6c6f', eth]);
    const [signRequest] = await waitForPending(background);

    await popupOk(background, { type: 'revokeOrigin', origin: DAPP });
    expect(await sign).toMatchObject({ ok: false, code: 4100 });
    const after = await state(background);
    expect(after.pendingApprovals).toEqual([]);
    expect(after.approvedOrigins).toEqual([]);
    expect(browser.local.data.get(GRANTS_STORAGE_KEY)).toEqual({});

    expect(
      await popup(background, {
        type: 'resolveApproval',
        id: signRequest?.id ?? '',
        approved: true,
      })
    ).toMatchObject({ ok: false });
  });

  it('locking rejects every waiting request', async () => {
    const { background } = await startUnlocked();
    const connect = dapp(background, 'eth_requestAccounts');
    await waitForPending(background);
    await popupOk(background, { type: 'lock' });
    expect(await connect).toMatchObject({ ok: false, code: 4100 });
    expect((await state(background)).pendingApprovals).toEqual([]);
  });

  it('answers only the request whose id was approved', async () => {
    const { background } = await startUnlocked();
    const first = dapp(background, 'eth_requestAccounts', undefined, 'https://a.example');
    const second = dapp(background, 'eth_requestAccounts', undefined, 'https://b.example');
    const pending = await waitForPending(background, 2);
    const secondRequest = pending.find((request) => request.origin === 'https://b.example');

    await popupOk(background, {
      type: 'resolveApproval',
      id: secondRequest?.id ?? '',
      approved: false,
    });
    expect(await second).toMatchObject({ ok: false, code: 4001 });
    const remaining = (await state(background)).pendingApprovals;
    expect(remaining.map((request) => request.origin)).toEqual(['https://a.example']);

    expect(
      await popup(background, { type: 'resolveApproval', id: 'req-unknown', approved: true })
    ).toMatchObject({ ok: false });
    expect((await state(background)).pendingApprovals).toHaveLength(1);

    await popupOk(background, {
      type: 'resolveApproval',
      id: remaining[0]?.id ?? '',
      approved: true,
    });
    expect(await first).toMatchObject({ ok: true });
  });

  it('uses one prompt window, closes it when the queue empties, and rejects when the user closes it', async () => {
    const browser = createFakeBrowser();
    const api = browser.api();
    const background = createBackground({ chromeApi: api });
    await background.ready;
    await popupOk(background, {
      type: 'importWallet',
      password: PASSWORD,
      mnemonic: TEST_MNEMONIC,
    });

    const a = dapp(background, 'eth_requestAccounts', undefined, 'https://a.example');
    const b = dapp(background, 'eth_requestAccounts', undefined, 'https://b.example');
    const pending = await waitForPending(background, 2);
    await vi.waitUntil(() => browser.openWindows.size === 1);
    expect(browser.createdWindows).toHaveLength(1);

    for (const request of pending) {
      await popupOk(background, { type: 'resolveApproval', id: request.id, approved: true });
    }
    await Promise.all([a, b]);
    await vi.waitUntil(() => browser.openWindows.size === 0);

    const c = dapp(background, 'sol_connect', undefined, 'https://c.example');
    await waitForPending(background);
    await vi.waitUntil(() => browser.openWindows.size === 1);
    const [windowId] = [...browser.openWindows];
    api.closeWindow(windowId ?? -1);
    expect(await c).toMatchObject({ ok: false, code: 4001 });
  });

  it('caps waiting requests per site', async () => {
    const { background } = await startUnlocked();
    for (let i = 0; i < 5; i += 1) void dapp(background, 'eth_requestAccounts');
    await waitForPending(background, 5);
    expect(await dapp(background, 'eth_requestAccounts')).toMatchObject({
      ok: false,
      code: -32002,
    });
  });
});
