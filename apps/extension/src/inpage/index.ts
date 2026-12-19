import {
  announceEip6963Provider,
  createEthereumProvider,
  createLeatherProvider,
  createSolanaProvider,
  createStackrRpcProvider,
  createStackrSolanaProvider,
  createSuiProvider,
  installWindowProviders,
  type StackrNamespace,
} from './providers.js';

/**
 * MAIN-world inpage provider entry for the Stackr Browser Extension.
 *
 * Exposes:
 * - EIP-1193 + EIP-6963 (`eip6963:announceProvider`) EVM provider
 *   (`window.stackr.ethereum` + non-destructive `window.ethereum`)
 * - Leather-compatible BTC + STX JSON-RPC 2.0 provider
 *   (`window.stackr.leather` + non-destructive `window.LeatherProvider`,
 *   `window.btc`, and `window.StacksProvider`)
 * - Phantom-compatible Solana provider
 *   (non-destructive `window.phantom.solana`)
 * - Existing Stackr native namespaces (`window.stackr.btc`,
 *   `window.stackr.stacks`, `window.stackr.solana`, `window.stackr.sui`)
 */
declare global {
  interface Window {
    stackr?: StackrNamespace;
    ethereum?: unknown;
    LeatherProvider?: unknown;
    phantom?: unknown;
    btc?: unknown;
    StacksProvider?: unknown;
  }
}

const REQUEST_SOURCE = 'stackr-inpage';
const RESPONSE_SOURCE = 'stackr-content';

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

let nextId = 0;
const inflight = new Map<string, PendingCall>();

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!isRecord(data) || data.source !== RESPONSE_SOURCE || typeof data.id !== 'string') {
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

const ethereumProvider = createEthereumProvider(callBackground);
const leatherProvider = createLeatherProvider(callBackground);
const btcProvider = createStackrRpcProvider(callBackground);
const stacksProvider = createStackrRpcProvider(callBackground);
const stackrSolanaProvider = createStackrSolanaProvider(callBackground);
const phantomSolanaProvider = createSolanaProvider(callBackground);
const suiProvider = createSuiProvider(callBackground);

installWindowProviders(window, {
  ethereum: ethereumProvider,
  leather: leatherProvider,
  btc: btcProvider,
  stacks: stacksProvider,
  solana: stackrSolanaProvider,
  phantomSolana: phantomSolanaProvider,
  sui: suiProvider,
});

announceEip6963Provider(window, ethereumProvider);
