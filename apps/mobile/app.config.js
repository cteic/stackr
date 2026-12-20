// Expo inlines every EXPO_PUBLIC_* value into the JavaScript bundle at build
// time, before any app code runs. The startup check in
// src/lib/solana-rpc-config.ts cannot stop a keyed Solana RPC URL from being
// shipped, so the same keyless-origin rule runs here too. Every Expo build
// path (start, export, export:embed, prebuild, EAS) reads this config first,
// so a refused value stops the build before anything is bundled.
const { checkSolanaRpcUrl } = require('@stackr/services/solana-rpc-url');

function assertKeylessSolanaRpc(env) {
  const check = checkSolanaRpcUrl(env.EXPO_PUBLIC_SOLANA_RPC_URL);
  if (!check.ok) {
    throw new Error(`EXPO_PUBLIC_SOLANA_RPC_URL refused: ${check.error}`);
  }
}

module.exports = ({ config }) => {
  assertKeylessSolanaRpc(process.env);
  return config;
};
module.exports.assertKeylessSolanaRpc = assertKeylessSolanaRpc;
