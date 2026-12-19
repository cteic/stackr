import { afterEach, describe, expect, it, vi } from 'vitest';

import { createInpageBridge } from './bridge.js';
import {
  createEthereumProvider,
  createLeatherProvider,
  createSolanaProvider,
} from './providers.js';

afterEach(() => {
  vi.useRealTimers();
});

function bridgeWithPosts(timeoutMs?: number) {
  const posts: unknown[] = [];
  let id = 0;
  const bridge = createInpageBridge({
    post: (message) => posts.push(message),
    timeoutMs,
    makeId: () => {
      id += 1;
      return `call-${id}`;
    },
  });
  return { bridge, posts };
}

describe('inpage bridge', () => {
  it('rejects with the provider error code the wallet sent', async () => {
    const { bridge } = bridgeWithPosts();
    const call = bridge.call('personal_sign', ['0x00']);
    bridge.handleMessage({
      source: 'stackr-content',
      id: 'call-1',
      ok: false,
      error: 'Origin is not connected',
      code: 4100,
    });
    await expect(call).rejects.toMatchObject({ code: 4100, message: 'Origin is not connected' });
    expect(bridge.inflightCount()).toBe(0);
  });

  it('maps an unknown error code to an internal error', async () => {
    const { bridge } = bridgeWithPosts();
    const call = bridge.call('eth_accounts');
    bridge.handleMessage({ source: 'stackr-content', id: 'call-1', ok: false, code: 12345 });
    await expect(call).rejects.toMatchObject({ code: -32603 });
  });

  it('times out a request nobody answers and forgets it', async () => {
    vi.useFakeTimers();
    const { bridge } = bridgeWithPosts(1_000);
    const call = bridge.call('eth_requestAccounts');
    const assertion = expect(call).rejects.toMatchObject({ code: -32603 });
    vi.advanceTimersByTime(1_001);
    await assertion;
    expect(bridge.inflightCount()).toBe(0);
  });

  it('cleans up at once when the request cannot be posted', async () => {
    const bridge = createInpageBridge({
      post: () => {
        throw new DOMException('could not be cloned', 'DataCloneError');
      },
    });
    await expect(bridge.call('personal_sign', [() => 1])).rejects.toMatchObject({ code: -32602 });
    expect(bridge.inflightCount()).toBe(0);
  });

  it('gives the Leather provider a JSON-RPC error response', async () => {
    const { bridge } = bridgeWithPosts();
    const leather = createLeatherProvider(bridge.call, () => 'leather-1');
    const call = leather.request('getAddresses');
    bridge.handleMessage({
      source: 'stackr-content',
      id: 'call-1',
      ok: false,
      error: 'User rejected request',
      code: 4001,
    });
    await expect(call).rejects.toEqual({
      jsonrpc: '2.0',
      id: 'leather-1',
      error: { code: 4001, message: 'User rejected request' },
    });
  });

  it('tells the page providers when the site loses its grant', async () => {
    const { bridge } = bridgeWithPosts();
    const ethereum = createEthereumProvider(bridge.call, bridge);
    const solana = createSolanaProvider(bridge.call, bridge);
    const accountsChanged: unknown[] = [];
    const disconnects: unknown[] = [];
    ethereum.on('accountsChanged', (accounts) => accountsChanged.push(accounts));
    solana.on('disconnect', () => disconnects.push(true));

    const accounts = ethereum.request({ method: 'eth_requestAccounts' });
    bridge.handleMessage({
      source: 'stackr-content',
      id: 'call-1',
      ok: true,
      result: ['0x9858EfFD232B4033E47d90003D41EC34EcaEda94'],
    });
    await accounts;
    const connect = solana.connect();
    bridge.handleMessage({
      source: 'stackr-content',
      id: 'call-2',
      ok: true,
      result: { address: '11111111111111111111111111111111' },
    });
    await connect;
    expect(solana.isConnected).toBe(true);

    bridge.handleMessage({
      source: 'stackr-content',
      event: 'grantsRemoved',
      chains: ['eth', 'sol'],
    });
    expect(accountsChanged).toEqual([['0x9858EfFD232B4033E47d90003D41EC34EcaEda94'], []]);
    expect(solana.isConnected).toBe(false);
    expect(solana.publicKey).toBeNull();
    expect(disconnects).toHaveLength(1);
  });

  it('tells the Ethereum provider when the wallet locks', async () => {
    const { bridge } = bridgeWithPosts();
    const ethereum = createEthereumProvider(bridge.call, bridge);
    const accountsChanged: unknown[] = [];
    ethereum.on('accountsChanged', (accounts) => accountsChanged.push(accounts));

    const accounts = ethereum.request({ method: 'eth_accounts' });
    bridge.handleMessage({
      source: 'stackr-content',
      id: 'call-1',
      ok: true,
      result: ['0x9858EfFD232B4033E47d90003D41EC34EcaEda94'],
    });
    await accounts;
    bridge.handleMessage({ source: 'stackr-content', event: 'locked' });
    bridge.handleMessage({ source: 'stackr-page', event: 'locked' });
    expect(accountsChanged).toEqual([['0x9858EfFD232B4033E47d90003D41EC34EcaEda94'], []]);
  });
});
