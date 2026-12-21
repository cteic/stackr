import { afterEach, describe, expect, it } from 'vitest';

import {
  checkSolanaRpcUrl,
  configureSolanaRpcUrl,
  resolveSolanaRpcUrl,
  SOLANA_PROXY_PATH,
  solanaPublicRpcUrl,
} from './sol-rpc.js';

describe('resolveSolanaRpcUrl', () => {
  it('targets the same-origin proxy path in the browser', () => {
    // `fetch` resolves this relative path against the document origin, so the
    // request lands on the key-bearing proxy route.
    expect(resolveSolanaRpcUrl(true)).toBe(SOLANA_PROXY_PATH);
  });

  it('falls back to the public RPC outside the browser (SSR/tests/server)', () => {
    // No origin to resolve a relative path against, so the request needs an
    // absolute URL it can fetch directly.
    expect(resolveSolanaRpcUrl(false)).toBe(solanaPublicRpcUrl);
  });

  it('keeps the public fallback an absolute URL fetch can consume', () => {
    expect(() => new URL(solanaPublicRpcUrl)).not.toThrow();
  });
});

describe('configureSolanaRpcUrl', () => {
  afterEach(() => {
    configureSolanaRpcUrl(undefined);
  });

  it('keeps the public endpoint as the default', () => {
    expect(configureSolanaRpcUrl(undefined)).toBe(solanaPublicRpcUrl);
    expect(configureSolanaRpcUrl('   ')).toBe(solanaPublicRpcUrl);
    expect(resolveSolanaRpcUrl(false)).toBe(solanaPublicRpcUrl);
  });

  it('accepts a bare keyless https origin; the browser keeps the proxy', () => {
    expect(checkSolanaRpcUrl(' https://rpc.example.org ')).toEqual({
      ok: true,
      url: 'https://rpc.example.org',
    });
    expect(checkSolanaRpcUrl('https://rpc.example.org/')).toEqual({
      ok: true,
      url: 'https://rpc.example.org',
    });
    expect(configureSolanaRpcUrl('https://rpc.example.org:8443')).toBe(
      'https://rpc.example.org:8443'
    );
    expect(resolveSolanaRpcUrl(false)).toBe('https://rpc.example.org:8443');
    expect(resolveSolanaRpcUrl(true)).toBe(SOLANA_PROXY_PATH);
  });

  it.each([
    ['a token in the path', 'https://x.solana-mainnet.quiknode.pro/abc123token/', /bare origin/],
    ['a key in a versioned path', 'https://solana-mainnet.g.alchemy.com/v2/key', /bare origin/],
    ['a key in the query', 'https://rpc.example.org/?api-key=abc', /bare origin/],
    ['an empty query', 'https://rpc.example.org/?', /bare origin/],
    ['credentials', 'https://user:secret@rpc.example.org', /credentials/],
    ['a fragment', 'https://rpc.example.org/#key', /bare origin/],
    ['http', 'http://rpc.example.org', /https/],
    ['not a URL', 'not a url', /not a valid URL/],
  ])('refuses %s loudly and keeps the current endpoint', (_name, raw, reason) => {
    const check = checkSolanaRpcUrl(raw);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.error).toMatch(reason);
    expect(check.error).toMatch(/keyless endpoints only.*server-side proxy/);
    expect(() => configureSolanaRpcUrl(raw)).toThrow(/keyless endpoints only/);
    expect(resolveSolanaRpcUrl(false)).toBe(solanaPublicRpcUrl);
  });
});
