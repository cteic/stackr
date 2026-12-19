/**
 * MAIN-world inpage provider for Stackr Browser Extension.
 *
 * Exposes:
 * - EIP-1193 + EIP-6963 (`eip6963:announceProvider`) EVM provider (`window.stackr.ethereum`)
 * - WBIP-004 / Leather-compatible BTC provider (`window.stackr.btc` + `window.btc` fallback)
 * - SIP-030 Stacks provider (`window.stackr.stacks` + `window.StacksProvider` fallback)
 * - SOL & SUI helper namespace (`window.stackr.solana`, `window.stackr.sui`)
 */
const REQUEST_SOURCE = 'stackr-inpage';
const RESPONSE_SOURCE = 'stackr-content';

const STACKR_ICON_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#000000"/><rect x="10" y="30" width="8" height="22" fill="#849eff"/><rect x="22" y="20" width="8" height="32" fill="#f7931a"/><rect x="34" y="12" width="8" height="40" fill="#7f80ff"/><rect x="46" y="24" width="8" height="28" fill="#b97cff"/></svg>'
  );

let nextId = 0;
const inflight = new Map<
  string,
  { resolve: (value: unknown) => void; reject: (err: Error) => void }
>();

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  const data = event.data as Record<string, unknown> | null;
  if (
    data === null ||
    typeof data !== 'object' ||
    data.source !== RESPONSE_SOURCE ||
    typeof data.id !== 'string'
  ) {
    return;
  }
  const pending = inflight.get(data.id);
  if (pending === undefined) return;
  inflight.delete(data.id);
  if (data.ok === true) {
    pending.resolve(data.result);
  } else {
    pending.reject(
      new Error(typeof data.error === 'string' ? data.error : 'Stackr Wallet request failed')
    );
  }
});

function callBackground(method: string, params?: unknown): Promise<unknown> {
  nextId += 1;
  const id = `stackr-${Date.now()}-${nextId}`;
  return new Promise((resolve, reject) => {
    inflight.set(id, { resolve, reject });
    window.postMessage({ source: REQUEST_SOURCE, id, method, params }, window.location.origin);
  });
}

const listeners = new Map<string, Set<(...args: unknown[]) => void>>();

function emitEvent(event: string, ...args: unknown[]): void {
  const set = listeners.get(event);
  if (set === undefined) return;
  for (const listener of set) {
    try {
      listener(...args);
    } catch {
      // One dapp listener failing must not break other listeners.
    }
  }
}

let lastEmittedAccountsKey = '';

function notifyAccountsIfChanged(accounts: unknown): void {
  if (!Array.isArray(accounts)) return;
  const normalized = accounts.filter((item): item is string => typeof item === 'string');
  const key = normalized.map((addr) => addr.toLowerCase()).join(',');
  if (key === lastEmittedAccountsKey) return;
  lastEmittedAccountsKey = key;
  emitEvent('accountsChanged', normalized);
}

const ethereumProvider = {
  isStackr: true,
  async request(args: { method: string; params?: unknown[] }): Promise<unknown> {
    const result = await callBackground(args.method, args.params);
    if (args.method === 'eth_requestAccounts' || args.method === 'eth_accounts') {
      notifyAccountsIfChanged(result);
    }
    return result;
  },
  on(event: string, listener: (...args: unknown[]) => void): void {
    let set = listeners.get(event);
    if (set === undefined) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(listener);
  },
  removeListener(event: string, listener: (...args: unknown[]) => void): void {
    listeners.get(event)?.delete(listener);
  },
};

const btcProvider = {
  isStackr: true,
  request(method: string, params?: unknown): Promise<unknown> {
    return callBackground(method, params);
  },
};

const stacksProvider = {
  isStackr: true,
  request(method: string, params?: unknown): Promise<unknown> {
    return callBackground(method, params);
  },
};

const solanaProvider = {
  isStackr: true,
  getAddress: () => callBackground('sol_getAddress'),
  signMessage: (message: string) => callBackground('sol_signMessage', { message }),
};

const suiProvider = {
  isStackr: true,
  getAddress: () => callBackground('sui_getAddress'),
  signMessage: (message: string) => callBackground('sui_signMessage', { message }),
};

const win = window as unknown as Record<string, unknown>;
win.stackr = {
  ethereum: ethereumProvider,
  btc: btcProvider,
  stacks: stacksProvider,
  solana: solanaProvider,
  sui: suiProvider,
};

// Expose standard fallbacks only when another wallet hasn't claimed them
if (win.btc === undefined) win.btc = btcProvider;
if (win.StacksProvider === undefined) win.StacksProvider = stacksProvider;

// EIP-6963 multi-provider announcement (coexists cleanly with MetaMask/Rabby)
const eip6963Detail = Object.freeze({
  info: Object.freeze({
    uuid: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    name: 'Stackr Wallet',
    icon: STACKR_ICON_DATA_URI,
    rdns: 'ie.stackr.wallet',
  }),
  provider: ethereumProvider,
});

function announceEip6963(): void {
  window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: eip6963Detail }));
}

window.addEventListener('eip6963:requestProvider', announceEip6963);
announceEip6963();
