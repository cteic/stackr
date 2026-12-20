import { configureSolanaRpcUrl, resolveSolanaRpcUrl, solanaPublicRpcUrl } from '@stackr/services';
import { afterEach, describe, expect, it } from 'vitest';

import { applySolanaRpcConfig, buildTimeSolanaRpcUrl } from './solana-rpc-config.js';

describe('applySolanaRpcConfig', () => {
  afterEach(() => {
    configureSolanaRpcUrl(undefined);
  });

  it('has no build-time value outside a build, so the public endpoint stays', () => {
    expect(buildTimeSolanaRpcUrl()).toBeUndefined();
    expect(applySolanaRpcConfig()).toBe(solanaPublicRpcUrl);
  });

  it('uses a configured https endpoint and ignores one that could carry a key', () => {
    expect(applySolanaRpcConfig('https://rpc.example.org/solana')).toBe(
      'https://rpc.example.org/solana'
    );
    expect(resolveSolanaRpcUrl(false)).toBe('https://rpc.example.org/solana');
    expect(applySolanaRpcConfig('https://rpc.example.org/?api-key=x')).toBe(solanaPublicRpcUrl);
  });
});
