import { configureSolanaRpcUrl } from '@stackr/services';

/**
 * Point Solana reads and broadcasts at `EXPO_PUBLIC_SOLANA_RPC_URL` when it is
 * set. Unset, empty or unacceptable (not https, or carrying a key in the URL)
 * keeps the public mainnet endpoint. `EXPO_PUBLIC_*` values are inlined into
 * the bundle, so the URL must never hold a secret. Returns the URL in effect.
 */
export function applySolanaRpcConfig(
  env: { EXPO_PUBLIC_SOLANA_RPC_URL?: string } = {
    EXPO_PUBLIC_SOLANA_RPC_URL: process.env.EXPO_PUBLIC_SOLANA_RPC_URL,
  }
): string {
  return configureSolanaRpcUrl(env.EXPO_PUBLIC_SOLANA_RPC_URL);
}
