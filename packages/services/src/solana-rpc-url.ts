/**
 * The keyless-origin rule for a Solana RPC URL set at build time. It has no
 * imports, so build tooling (the extension build script and the mobile Expo
 * config) can load it on its own through `@stackr/services/solana-rpc-url`
 * and refuse a keyed URL before it is bundled.
 */

export type SolanaRpcUrlCheck = { ok: true; url: string | null } | { ok: false; error: string };

/** Why a keyed endpoint cannot be set here; part of every refusal. */
const KEYLESS_ONLY =
  'This setting is for keyless endpoints only, because the value ships in the app bundle. A keyed endpoint needs a server-side proxy.';

/**
 * Check a Solana RPC URL from build-time config. The value is inlined into a
 * public bundle, and providers put keys in the path as well as the query
 * (`/<token>/`, `/v2/<key>`), so only a bare `https:` origin is accepted: an
 * empty path, and no query, fragment or credentials. Unset or empty means the
 * public endpoint (`url: null`). Anything else is refused with a reason.
 */
export function checkSolanaRpcUrl(raw: string | undefined): SolanaRpcUrlCheck {
  const trimmed = raw?.trim() ?? '';
  if (trimmed === '') return { ok: true, url: null };
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: `Solana RPC URL is not a valid URL. ${KEYLESS_ONLY}` };
  }
  if (url.protocol !== 'https:') {
    return { ok: false, error: `Solana RPC URL must use https. ${KEYLESS_ONLY}` };
  }
  if (url.username !== '' || url.password !== '') {
    return { ok: false, error: `Solana RPC URL must not carry credentials. ${KEYLESS_ONLY}` };
  }
  if (url.pathname !== '/' || trimmed.includes('?') || trimmed.includes('#')) {
    return {
      ok: false,
      error: `Solana RPC URL must be a bare origin, such as https://rpc.example.org, with no path, query or fragment. ${KEYLESS_ONLY}`,
    };
  }
  return { ok: true, url: url.origin };
}
