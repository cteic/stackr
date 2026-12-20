import { configureSolanaRpcUrl } from '@stackr/services';

/** Inlined by `scripts/build.mjs` from `STACKR_SOLANA_RPC_URL`; absent in tests. */
declare const __STACKR_SOLANA_RPC_URL__: string | undefined;

/** The Solana RPC URL the build was given, if any. */
export function buildTimeSolanaRpcUrl(): string | undefined {
  return typeof __STACKR_SOLANA_RPC_URL__ === 'string' ? __STACKR_SOLANA_RPC_URL__ : undefined;
}

/**
 * Point Solana reads and broadcasts at the build's `STACKR_SOLANA_RPC_URL`.
 * Unset or empty keeps the public mainnet endpoint. The value ships in the
 * bundle, so it is for keyless endpoints only: a bare https origin. The build
 * already refuses anything else; this throws too, as a second guard. Returns
 * the URL in effect.
 */
export function applySolanaRpcConfig(raw: string | undefined = buildTimeSolanaRpcUrl()): string {
  return configureSolanaRpcUrl(raw);
}
