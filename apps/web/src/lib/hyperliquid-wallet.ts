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

export async function connectInjectedEvmAccount(provider: Eip1193Provider): Promise<string> {
  const result = await provider.request({ method: 'eth_requestAccounts' });
  if (
    !Array.isArray(result) ||
    typeof result[0] !== 'string' ||
    !/^0x[0-9a-fA-F]{40}$/.test(result[0])
  ) {
    throw new Error('Wallet did not return a valid 0x EVM account');
  }
  return result[0];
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
