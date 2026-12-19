import { resolveEthRpcUrl } from '@stackr/services';
import { createPublicClient, http } from 'viem';
import { mainnet } from 'viem/chains';

function getPublicClient() {
  // Same-origin proxy in the browser (where these queries run), public RPC
  // otherwise — the Alchemy key never reaches the client. See `resolveEthRpcUrl`.
  return createPublicClient({
    chain: mainnet,
    transport: http(resolveEthRpcUrl()),
  });
}

export function lookupEnsName(address: `0x${string}`): Promise<string | null> {
  return getPublicClient().getEnsName({ address });
}

export function lookupEnsAddress(name: string): Promise<`0x${string}` | null> {
  return getPublicClient().getEnsAddress({ name });
}
