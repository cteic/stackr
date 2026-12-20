import { afterEach, describe, expect, it } from 'vitest';

import {
  configureSolanaRpcUrl,
  parseSolanaRpcUrl,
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

  it('points direct calls at a configured https endpoint; the browser keeps the proxy', () => {
    expect(configureSolanaRpcUrl(' https://rpc.example.org/solana ')).toBe(
      'https://rpc.example.org/solana'
    );
    expect(resolveSolanaRpcUrl(false)).toBe('https://rpc.example.org/solana');
    expect(resolveSolanaRpcUrl(true)).toBe(SOLANA_PROXY_PATH);
  });

  it('refuses a value that is not https or could carry a key, and falls back to public', () => {
    for (const raw of [
      'http://rpc.example.org',
      'https://user:secret@rpc.example.org',
      'https://rpc.example.org/?api-key=abc',
      'https://rpc.example.org/#key',
      'not a url',
    ]) {
      expect(parseSolanaRpcUrl(raw)).toBe(null);
      expect(configureSolanaRpcUrl(raw)).toBe(solanaPublicRpcUrl);
    }
  });
});
