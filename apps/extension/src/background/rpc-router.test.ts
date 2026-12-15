import { createSigner, type SecureStorage } from '@stackr/signer';
import { describe, expect, it } from 'vitest';

import { createRpcRouter } from './rpc-router.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

function createMemoryStorage(): SecureStorage {
  const map = new Map<string, string>();
  return {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}

describe('extension RPC router', () => {
  it('gates first-time dapp connection behind user approval and remembers approved origin', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });

    const connectPromise = router.handleRpc({
      origin: 'https://app.hyperliquid.xyz',
      method: 'eth_requestAccounts',
    });

    const pending = router.listPendingApprovals();
    expect(pending).toHaveLength(1);
    expect(pending[0]?.origin).toBe('https://app.hyperliquid.xyz');
    expect(pending[0]?.chain).toBe('eth');

    await router.resolveApproval(pending[0]!.id, true);
    const accounts = (await connectPromise) as string[];
    expect(accounts[0]).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(router.isOriginApproved('https://app.hyperliquid.xyz')).toBe(true);

    // Subsequent eth_accounts returns immediately without re-prompting
    await expect(
      router.handleRpc({ origin: 'https://app.hyperliquid.xyz', method: 'eth_accounts' })
    ).resolves.toEqual(accounts);
  });

  it('supports Leather/WBIP-004 BTC + SIP-030 STX address discovery and message signing', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://stackr.ie');

    const res = (await router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'getAddresses',
    })) as { addresses: Array<{ symbol: string; address: string }> };
    expect(res.addresses.map((a) => a.symbol)).toEqual(['BTC', 'STX']);
    expect(res.addresses[0]?.address).toMatch(/^bc1p/);
    expect(res.addresses[1]?.address).toMatch(/^SP/);

    const stxSignPromise = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'stx_signMessage',
      params: { message: 'Sign in to Stackr' },
    });
    const [req] = router.listPendingApprovals();
    expect(req?.method).toBe('stx_signMessage');
    await router.resolveApproval(req!.id, true);

    const signed = (await stxSignPromise) as { signature: string };
    expect(signed.signature.length).toBeGreaterThan(64);
  });

  it('signs Hyperliquid EIP-712 typed data via eth_signTypedData_v4 after approval', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://stackr.ie');

    const typedData = {
      domain: {
        name: 'Exchange',
        version: '1',
        chainId: 1337,
        verifyingContract: '0x0000000000000000000000000000000000000000',
      },
      types: {
        Agent: [
          { name: 'source', type: 'string' },
          { name: 'connectionId', type: 'bytes32' },
        ],
      },
      primaryType: 'Agent',
      message: {
        source: 'b',
        connectionId: `0x${'ab'.repeat(32)}`,
      },
    };

    const sigPromise = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'eth_signTypedData_v4',
      params: ['0x0000000000000000000000000000000000000000', JSON.stringify(typedData)],
    });
    const [req] = router.listPendingApprovals();
    expect(req?.summary).toContain('Agent');
    await router.resolveApproval(req!.id, true);

    const sig = await sigPromise;
    expect(sig).toMatch(/^0x[0-9a-fA-F]{130}$/);
  });

  it('rejects requests when vault is locked or user rejects', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    let unlocked = false;
    const router = createRpcRouter({ signer, isUnlocked: () => unlocked });

    await expect(
      router.handleRpc({ origin: 'https://stackr.ie', method: 'eth_requestAccounts' })
    ).rejects.toThrow('locked');

    unlocked = true;
    const promise = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'eth_requestAccounts',
    });
    const [req] = router.listPendingApprovals();
    await router.resolveApproval(req!.id, false);
    await expect(promise).rejects.toThrow('User rejected');
  });
});
