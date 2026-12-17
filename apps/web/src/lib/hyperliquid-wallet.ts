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

interface WindowWithEthereum {
  ethereum?: Eip1193Provider;
  stackr?: {
    ethereum?: Eip1193Provider;
  };
}

/**
 * Resolve an injected EVM provider, preferring Stackr Extension when present
 * and falling back to standard `window.ethereum` (MetaMask, Rabby, etc.).
 */
export function resolveInjectedEvmProvider(): Eip1193Provider | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as WindowWithEthereum;
  return win.stackr?.ethereum ?? win.ethereum ?? null;
}

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const POSITIVE_DECIMAL_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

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

/**
 * Strictly parse a positive decimal string. Rejects trailing junk (`100abc`),
 * zero, negatives, and non-finite inputs.
 */
export function parsePositiveDecimalInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!POSITIVE_DECIMAL_RE.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export interface ResolvedLimitPrice {
  valid: boolean;
  price: number | null;
  error: string | null;
}

/**
 * Resolve the limit price input for an order ticket. Only an empty input falls
 * back to `markPx`; any non-empty invalid string (0, negative, non-numeric) is
 * rejected rather than silently defaulting to market price.
 */
export function resolveLimitPriceInput(
  rawInput: string,
  markPx: number | undefined
): ResolvedLimitPrice {
  const trimmed = rawInput.trim();
  if (trimmed === '') {
    if (markPx !== undefined && Number.isFinite(markPx) && markPx > 0) {
      return { valid: true, price: markPx, error: null };
    }
    return { valid: false, price: null, error: null };
  }
  const parsed = parsePositiveDecimalInput(trimmed);
  if (parsed === null) {
    return {
      valid: false,
      price: null,
      error: 'Enter a valid positive limit price, or leave blank to use mark price.',
    };
  }
  return { valid: true, price: parsed, error: null };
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

  const expectedChainIdHex = `0x${typedData.domain.chainId.toString(16)}`;
  const activeChainId = await params.provider.request({ method: 'eth_chainId' });
  if (
    typeof activeChainId === 'string' &&
    activeChainId.trim() !== '' &&
    activeChainId.toLowerCase() !== expectedChainIdHex.toLowerCase()
  ) {
    try {
      await params.provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: expectedChainIdHex }],
      });
    } catch {
      const targetName = params.isTestnet ? 'Arbitrum Sepolia (421614)' : 'Arbitrum One (42161)';
      throw new Error(
        `Switch your EVM wallet to ${targetName} (${expectedChainIdHex}) before approving the Hyperliquid builder fee.`
      );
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
