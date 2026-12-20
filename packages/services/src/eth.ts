import type { Balance } from '@stackr/models';
import { BalanceSchema, chainMeta } from '@stackr/models';
import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import { formatBaseUnits } from './base-units.js';
import { resolveEthRpcUrl } from './eth-rpc.js';
import { ETHERSCAN_UPSTREAM_HEADER, resolveEtherscanBase } from './etherscan-config.js';
import type { BalanceAdapter } from './ports.js';
import { isBrowserWithOrigin } from './runtime.js';
import { parseOrThrow } from './validate.js';

/**
 * Ingress schema for Etherscan's `account.balance` response. Etherscan wraps
 * every result in a `status`/`message`/`result` envelope and signals failure
 * via `status === '0'` (HTTP is still 200), so the envelope itself is the only
 * reliable success signal.
 */
const EtherscanBalanceSchema = z.object({
  status: z.string(),
  message: z.string(),
  result: z.string(),
});

const EthRpcBalanceSchema = z.object({
  result: z.string().regex(/^0x[0-9a-fA-F]+$/),
});

async function fetchEthBalanceViaRpc(address: string): Promise<string> {
  const res = await fetch(resolveEthRpcUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_getBalance',
      params: [address, 'latest'],
    }),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch ETH balance via RPC: ${res.status} ${res.statusText}`);
  }

  const data = parseOrThrow(EthRpcBalanceSchema, await res.json(), 'eth.fetchBalanceRpc(ingress)');
  return BigInt(data.result).toString();
}

/**
 * Whether Etherscan can be reached with a key. Outside a browser there is no
 * proxy, so requests go to the public base with no key and Etherscan V2 refuses
 * them. In the browser only the proxy knows; it says so in the
 * `x-stackr-etherscan-upstream` header, and a `public` answer is remembered for
 * the session so later reads go straight to JSON-RPC.
 */
let etherscanKeyless = false;

function etherscanHasKey(inBrowser: boolean): boolean {
  return inBrowser && !etherscanKeyless;
}

async function fetchEthBalanceViaEtherscan(address: string): Promise<string> {
  const params = new URLSearchParams({
    module: 'account',
    action: 'balance',
    address,
    tag: 'latest',
  });

  const res = await fetch(`${resolveEtherscanBase(true)}?${params}`);

  if (res.headers.get(ETHERSCAN_UPSTREAM_HEADER) === 'public') {
    etherscanKeyless = true;
  }

  if (!res.ok) {
    throw new Error(`Failed to fetch ETH balance: ${res.status} ${res.statusText}`);
  }

  // Ingress boundary: validate the envelope, then check the in-band status.
  const data = parseOrThrow(EtherscanBalanceSchema, await res.json(), 'eth.fetchBalance(ingress)');

  if (data.status !== '1') {
    throw new Error(`Etherscan API error: ${data.message}`);
  }

  return data.result;
}

export async function fetchEthBalance(address: string): Promise<Balance> {
  assertValidAddress('eth', address);

  if (!etherscanHasKey(isBrowserWithOrigin())) {
    return toEthBalance(address, await fetchEthBalanceViaRpc(address));
  }

  let rawBalance: string;
  try {
    rawBalance = await fetchEthBalanceViaEtherscan(address);
  } catch (etherscanError) {
    // Etherscan V2 requires an API key and returns status "0" on keyless
    // requests; fall back to the same-origin JSON-RPC proxy (which forwards
    // keyless to public mainnet RPC) so local dev and unkeyed deploys still read
    // real ETH balances. If the fallback also fails, preserve the original
    // Etherscan error so callers see the primary failure reason.
    try {
      rawBalance = await fetchEthBalanceViaRpc(address);
    } catch {
      throw etherscanError;
    }
  }

  return toEthBalance(address, rawBalance);
}

function toEthBalance(address: string, rawBalance: string): Balance {
  const { decimals } = chainMeta.eth;
  const balance = formatBaseUnits(rawBalance, decimals);

  // Egress boundary: guarantee a valid domain `Balance` leaves the adapter.
  return parseOrThrow(
    BalanceSchema,
    {
      chain: 'eth',
      address,
      rawBalance,
      balance,
      updatedAt: new Date().toISOString(),
    },
    'eth.fetchBalance(egress)'
  );
}

/**
 * Etherscan-backed implementation of the ETH balance port. The Etherscan key is
 * now app-owned and applied server-side by the `/api/etherscan` proxy, so the
 * adapter no longer threads a caller-supplied key.
 */
export const ethBalanceAdapter: BalanceAdapter = {
  chain: 'eth',
  fetchBalance: (address) => fetchEthBalance(address),
};
