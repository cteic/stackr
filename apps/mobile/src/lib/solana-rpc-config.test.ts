import { configureSolanaRpcUrl, resolveSolanaRpcUrl, solanaPublicRpcUrl } from '@stackr/services';
import { afterEach, describe, expect, it } from 'vitest';

import { applySolanaRpcConfig } from './solana-rpc-config';

describe('applySolanaRpcConfig', () => {
  afterEach(() => {
    configureSolanaRpcUrl(undefined);
  });

  it('keeps the public endpoint when nothing is configured', () => {
    expect(applySolanaRpcConfig({})).toBe(solanaPublicRpcUrl);
    expect(resolveSolanaRpcUrl()).toBe(solanaPublicRpcUrl);
  });

  it('uses a configured https endpoint for every Solana call', () => {
    expect(applySolanaRpcConfig({ EXPO_PUBLIC_SOLANA_RPC_URL: 'https://rpc.example.org' })).toBe(
      'https://rpc.example.org/'
    );
    expect(resolveSolanaRpcUrl()).toBe('https://rpc.example.org/');
  });

  it('ignores a URL that would put a key in the app bundle', () => {
    expect(
      applySolanaRpcConfig({ EXPO_PUBLIC_SOLANA_RPC_URL: 'https://rpc.example.org/?api-key=x' })
    ).toBe(solanaPublicRpcUrl);
  });
});
