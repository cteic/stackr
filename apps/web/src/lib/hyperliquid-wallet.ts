import {
  computeOrderTicketMetrics,
  parsePositiveDecimalInput,
  resolveLimitPriceInput,
  type OrderTicketMetrics,
  type ResolvedLimitPrice,
} from '@stackr/features';
import {
  buildHyperliquidApproveBuilderFeeTypedData,
  buildHyperliquidPhantomAgentTypedData,
  submitHyperliquidApproveBuilderFee,
  submitHyperliquidExchangeAction,
  type HyperliquidBuilderConfig,
  type HyperliquidExchangeResult,
  type HyperliquidL1Action,
} from '@stackr/services';

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
}

function isEip1193Provider(value: unknown): value is Eip1193Provider {
  return (
    typeof value === 'object' &&
    value !== null &&
    'request' in value &&
    typeof value.request === 'function'
  );
}

function readProperty(source: unknown, key: string): unknown {
  if ((typeof source !== 'object' && typeof source !== 'function') || source === null) {
    return undefined;
  }
  return Reflect.get(source, key);
}

/**
 * Resolve an injected EVM provider, preferring Stackr Extension when present
 * and falling back to standard `window.ethereum` (MetaMask, Rabby, etc.).
 */
export function resolveInjectedEvmProvider(): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;
  const stackrProvider = readProperty(readProperty(window, 'stackr'), 'ethereum');
  if (isEip1193Provider(stackrProvider)) return stackrProvider;
  const injected = readProperty(window, 'ethereum');
  return isEip1193Provider(injected) ? injected : null;
}

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export { computeOrderTicketMetrics, parsePositiveDecimalInput, resolveLimitPriceInput };
export type { OrderTicketMetrics, ResolvedLimitPrice };

export async function connectInjectedEvmAccount(provider: Eip1193Provider): Promise<string> {
  const result = await provider.request({ method: 'eth_requestAccounts' });
  if (!Array.isArray(result) || typeof result[0] !== 'string' || !EVM_ADDRESS_RE.test(result[0])) {
    throw new Error('Wallet did not return a valid 0x EVM account');
  }
  return result[0];
}

/**
 * Subscribe to EIP-1193 `accountsChanged` events so UI state never keeps
 * signing with a stale or disconnected account.
 */
export function subscribeEvmAccountChanges(
  provider: Eip1193Provider,
  onAccountChange: (account: string | null) => void
): () => void {
  if (typeof provider.on !== 'function') {
    return () => {};
  }
  const listener = (accounts: unknown): void => {
    if (!Array.isArray(accounts) || accounts.length === 0) {
      onAccountChange(null);
      return;
    }
    const first = accounts[0];
    onAccountChange(typeof first === 'string' && EVM_ADDRESS_RE.test(first) ? first : null);
  };
  provider.on('accountsChanged', listener);
  return () => {
    provider.removeListener?.('accountsChanged', listener);
  };
}

const EIP712_DOMAIN_TYPE = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
] as const;

/**
 * Sign and submit a non-custodial Hyperliquid L1 action using an EIP-1193
 * wallet's `eth_signTypedData_v4`. Private keys never leave the user's wallet.
 */
export async function signAndSubmitHyperliquidAction(params: {
  provider: Eip1193Provider;
  account: string;
  action: HyperliquidL1Action;
  isTestnet: boolean;
  nonce?: number;
}): Promise<HyperliquidExchangeResult> {
  const nonce = params.nonce ?? Date.now();
  const typedData = buildHyperliquidPhantomAgentTypedData(params.action, nonce, {
    isTestnet: params.isTestnet,
  });

  const payload = JSON.stringify({
    domain: typedData.domain,
    types: {
      EIP712Domain: EIP712_DOMAIN_TYPE,
      ...typedData.types,
    },
    primaryType: typedData.primaryType,
    message: typedData.message,
  });

  const sig = await params.provider.request({
    method: 'eth_signTypedData_v4',
    params: [params.account, payload],
  });

  if (typeof sig !== 'string') {
    throw new Error('Wallet did not return a signature string');
  }

  return submitHyperliquidExchangeAction({
    action: params.action,
    nonce,
    signatureHex: sig,
    isTestnet: params.isTestnet,
  });
}

export interface ConfiguredHyperliquidBuilder {
  config: HyperliquidBuilderConfig;
  maxFeeRate: string;
}

/**
 * Resolve optional Hyperliquid Builder Code settings from public env vars.
 * Returns `null` unless `NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS` is a valid
 * 0x address so local/demo sessions never attach a hardcoded recipient.
 */
export function resolveConfiguredHyperliquidBuilder(): ConfiguredHyperliquidBuilder | null {
  const addr = (process.env.NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS ?? '').trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return null;

  const rawTenthsBps = Number.parseInt(
    process.env.NEXT_PUBLIC_HYPERLIQUID_BUILDER_FEE_TENTHS_BPS ?? '50',
    10
  );
  const tenthsBps =
    Number.isInteger(rawTenthsBps) && rawTenthsBps >= 0 && rawTenthsBps <= 100 ? rawTenthsBps : 50;
  const maxFeeRate = `${(tenthsBps / 1000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}%`;

  return {
    config: { b: addr.toLowerCase(), f: tenthsBps },
    maxFeeRate,
  };
}

/**
 * Read the wallet's active chain. Fails closed: a wallet that does not report
 * a hex chain id is treated as being on the wrong network.
 */
async function readActiveChainId(provider: Eip1193Provider): Promise<number> {
  const raw = await provider.request({ method: 'eth_chainId' });
  if (typeof raw !== 'string' || !/^0x[0-9a-fA-F]+$/.test(raw.trim())) {
    throw new Error('Your wallet did not report its network. Reconnect it and try again.');
  }
  return Number.parseInt(raw.trim(), 16);
}

const USER_REJECTED_CODE = 4001;

/**
 * Turn a wallet signing failure into a message the user can act on. Hyperliquid
 * order signatures use chain 1337, which some wallets (MetaMask among them)
 * refuse when it differs from the active network.
 */
export function describeHyperliquidSigningError(err: unknown): string {
  if (readProperty(err, 'code') === USER_REJECTED_CODE) {
    return 'You rejected the signature in your wallet.';
  }
  const rawMessage = readProperty(err, 'message');
  const message = typeof rawMessage === 'string' ? rawMessage : '';
  if (/chain\s*id|chainid|1337/i.test(message)) {
    return 'Your wallet refused the Hyperliquid order signature (chain 1337). Use the Stackr extension to sign orders.';
  }
  return message !== '' ? message : 'Signing or submission failed.';
}

/**
 * Sign and submit a one-time Arbitrum EIP-712 `approveBuilderFee` action so
 * Hyperliquid allows orders routed with the configured Stackr builder code.
 */
export async function signAndApproveHyperliquidBuilderFee(params: {
  provider: Eip1193Provider;
  account: string;
  builder: string;
  maxFeeRate: string;
  isTestnet: boolean;
  nonce?: number;
}): Promise<HyperliquidExchangeResult> {
  const nonce = params.nonce ?? Date.now();
  const typedData = buildHyperliquidApproveBuilderFeeTypedData({
    builder: params.builder,
    maxFeeRate: params.maxFeeRate,
    nonce,
    isTestnet: params.isTestnet,
  });

  const expectedChainId = typedData.domain.chainId;
  const expectedChainIdHex = `0x${expectedChainId.toString(16)}`;
  const targetName = params.isTestnet ? 'Arbitrum Sepolia (421614)' : 'Arbitrum One (42161)';
  const switchMessage = `Switch your EVM wallet to ${targetName} (${expectedChainIdHex}) before approving the Hyperliquid builder fee.`;

  if ((await readActiveChainId(params.provider)) !== expectedChainId) {
    try {
      await params.provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: expectedChainIdHex }],
      });
    } catch (err) {
      if (readProperty(err, 'code') === USER_REJECTED_CODE) {
        throw new Error('You cancelled the network switch in your wallet.');
      }
      throw new Error(switchMessage);
    }
    if ((await readActiveChainId(params.provider)) !== expectedChainId) {
      throw new Error(switchMessage);
    }
  }

  const payload = JSON.stringify({
    domain: typedData.domain,
    types: {
      EIP712Domain: EIP712_DOMAIN_TYPE,
      ...typedData.types,
    },
    primaryType: typedData.primaryType,
    message: typedData.message,
  });

  const sig = await params.provider.request({
    method: 'eth_signTypedData_v4',
    params: [params.account, payload],
  });

  if (typeof sig !== 'string') {
    throw new Error('Wallet did not return a signature string');
  }

  return submitHyperliquidApproveBuilderFee({
    builder: params.builder,
    maxFeeRate: params.maxFeeRate,
    nonce,
    signatureHex: sig,
    isTestnet: params.isTestnet,
  });
}
