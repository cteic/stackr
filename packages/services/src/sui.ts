import type { Balance } from '@stackr/models';
import { BalanceSchema, chainMeta } from '@stackr/models';
import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import { formatBaseUnits } from './base-units.js';
import type { BalanceAdapter } from './ports.js';
import { SUI_GRAPHQL_URL } from './sui-send.js';
import { parseOrThrow } from './validate.js';

/** The native SUI coin type; passing it explicitly keeps us to native balances. */
const SUI_COIN_TYPE = '0x2::sui::SUI';

/**
 * Ingress schema for the Sui GraphQL `address.balance` read. Sui retired
 * JSON-RPC on its public full nodes. `totalBalance` is a decimal string because
 * it can exceed 2^53 MIST, so it stays a string into the BigInt formatter. A
 * null address or balance means the address holds no SUI.
 */
const SuiBalanceSchema = z.object({
  data: z.object({
    address: z
      .object({
        balance: z
          .object({ totalBalance: z.string().regex(/^\d+$/, 'expected integer MIST') })
          .nullable(),
      })
      .nullable(),
  }),
});

const SUI_BALANCE_QUERY = `query ($owner: SuiAddress!, $coinType: String!) {
  address(address: $owner) { balance(coinType: $coinType) { totalBalance } }
}`;

export async function fetchSuiBalance(address: string): Promise<Balance> {
  assertValidAddress('sui', address);
  const res = await fetch(SUI_GRAPHQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: SUI_BALANCE_QUERY,
      variables: { owner: address, coinType: SUI_COIN_TYPE },
    }),
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch SUI balance: ${res.status} ${res.statusText}`);
  }

  // Ingress boundary: validate the JSON-RPC result before reading MIST.
  const data = parseOrThrow(SuiBalanceSchema, await res.json(), 'sui.fetchBalance(ingress)');

  // `totalBalance` stays a string into `formatBaseUnits`, whose BigInt math is
  // exact at MIST scale — no float ever touches it.
  const mist = data.data.address?.balance?.totalBalance ?? '0';
  const { decimals } = chainMeta.sui;
  const balance = formatBaseUnits(mist, decimals);

  // Egress boundary: guarantee a valid domain `Balance` leaves the adapter.
  return parseOrThrow(
    BalanceSchema,
    {
      chain: 'sui',
      address,
      rawBalance: mist,
      balance,
      updatedAt: new Date().toISOString(),
    },
    'sui.fetchBalance(egress)'
  );
}

/** Public-fullnode-backed implementation of the SUI balance port. */
export const suiBalanceAdapter: BalanceAdapter = {
  chain: 'sui',
  fetchBalance: (address) => fetchSuiBalance(address),
};
