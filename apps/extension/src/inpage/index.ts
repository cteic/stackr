import { createInpageBridge } from './bridge.js';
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

const bridge = createInpageBridge({
  post: (message) => window.postMessage(message, window.location.origin),
});

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  bridge.handleMessage(event.data);
});

const callBackground = bridge.call;

const ethereumProvider = createEthereumProvider(callBackground, bridge);
const leatherProvider = createLeatherProvider(callBackground);
const btcProvider = createStackrRpcProvider(callBackground);
const stacksProvider = createStackrRpcProvider(callBackground);
const stackrSolanaProvider = createStackrSolanaProvider(callBackground);
const phantomSolanaProvider = createSolanaProvider(callBackground, bridge);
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
