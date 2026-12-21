import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

// app.config.js is CommonJS because Expo loads it with require.
const loaded: unknown = createRequire(import.meta.url)('../app.config.js');

function appConfig(config: Record<string, unknown>): unknown {
  if (typeof loaded !== 'function') throw new Error('app.config.js must export a function');
  return loaded({ config });
}

describe('Expo app config', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('stops the build on a Solana RPC URL that could carry a key', () => {
    for (const raw of [
      'https://rpc.example.org/?api-key=x',
      'https://x.solana-mainnet.quiknode.pro/token/',
      'https://user:pass@rpc.example.org',
      'http://rpc.example.org',
    ]) {
      vi.stubEnv('EXPO_PUBLIC_SOLANA_RPC_URL', raw);
      expect(() => appConfig({ name: 'Stackr Wallet' })).toThrow(
        /EXPO_PUBLIC_SOLANA_RPC_URL refused: .*keyless endpoints only/
      );
    }
  });

  it('passes the config through for a keyless origin or no value', () => {
    const config = { name: 'Stackr Wallet' };
    vi.stubEnv('EXPO_PUBLIC_SOLANA_RPC_URL', 'https://rpc.example.org');
    expect(appConfig(config)).toBe(config);
    vi.stubEnv('EXPO_PUBLIC_SOLANA_RPC_URL', '');
    expect(appConfig(config)).toBe(config);
    vi.stubEnv('EXPO_PUBLIC_SOLANA_RPC_URL', undefined);
    expect(appConfig(config)).toBe(config);
  });
});
