import { configureSolanaRpcUrl } from '@stackr/services';

/**
 * Point Solana reads and broadcasts at `EXPO_PUBLIC_SOLANA_RPC_URL` when it is
 * set; unset or empty keeps the public mainnet endpoint. `EXPO_PUBLIC_*`
 * values ship in the app bundle, so this is for keyless endpoints only: a bare
 * https origin. Any other value (a path, query, fragment or credentials,
 * where providers put keys) throws at startup with the reason, so a keyed URL
 * never runs unnoticed. A keyed endpoint needs a server-side proxy. Returns
 * the URL in effect.
 */
export function applySolanaRpcConfig(
  env: { EXPO_PUBLIC_SOLANA_RPC_URL?: string } = {
    EXPO_PUBLIC_SOLANA_RPC_URL: process.env.EXPO_PUBLIC_SOLANA_RPC_URL,
  }
): string {
  return configureSolanaRpcUrl(env.EXPO_PUBLIC_SOLANA_RPC_URL);
}
