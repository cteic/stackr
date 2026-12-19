import {
  buildUnsignedBtcPsbt,
  buildUnsignedStxTransfer,
  createSigner,
  type SecureStorage,
} from '@stackr/signer';
import { describe, expect, it, vi } from 'vitest';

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

    const { address } = await signer.getAccount('eth', 0);
    const sigPromise = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'eth_signTypedData_v4',
      params: [address, JSON.stringify(typedData)],
    });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(req.summary).toContain('Agent');
    expect(req.payloadDisplay).toContain('"chainId": 1337');
    expect(req.payloadDisplay).toContain(address);
    await router.resolveApproval(req.id, true);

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

  it('shows what a Bitcoin or Stacks transaction does before it can be approved', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const shown: string[] = [];
    const router = createRpcRouter({
      signer,
      isUnlocked: () => true,
      onApprovalQueued: () => {
        shown.push(...router.listPendingApprovals().map((request) => request.payloadDisplay));
      },
    });
    router.approveOrigin('https://stackr.ie');
    const btc = await signer.getAccount('btc', 0);
    const stx = await signer.getAccount('stx', 0);
    const btcRecipient = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
    const stxRecipient = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';

    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid: '11'.repeat(32), vout: 0, valueSats: 500_000_000n }],
      senderXOnlyPublicKeyHex: btc.publicKey,
      recipientAddress: btcRecipient,
      amountSats: 499_990_000n,
      changeAddress: btc.address,
      changeSats: 0n,
    });
    const psbt = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'signPsbt',
      params: { psbtBase64 },
    });
    const btcRequest = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(btcRequest.payloadDisplay).toContain(`4.9999 BTC to ${btcRecipient}`);
    expect(shown).toEqual([btcRequest.payloadDisplay]);
    await router.resolveApproval(btcRequest.id, false);
    await expect(psbt).rejects.toThrow('User rejected');

    const { transactionHex } = await buildUnsignedStxTransfer({
      senderPublicKeyHex: stx.publicKey,
      recipientAddress: stxRecipient,
      amountMicroStx: 2_000_000n,
      feeMicroStx: 180n,
      nonce: 0n,
    });
    const transfer = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'stx_signTransaction',
      params: { transactionHex },
    });
    const stxRequest = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(stxRequest.payloadDisplay).toContain(`Send 2 STX to ${stxRecipient}`);
    await router.resolveApproval(stxRequest.id, false);
    await expect(transfer).rejects.toThrow('User rejected');
  });

  it('never queues a request it cannot describe or that names another account', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://stackr.ie');
    const { address } = await signer.getAccount('eth', 0);
    const stranger = `0x${'9'.repeat(40)}`;
    const request = (method: string, params: unknown) =>
      router.handleRpc({ origin: 'https://stackr.ie', method, params });

    await expect(request('signPsbt', { psbtBase64: 'AAAA' })).rejects.toThrow('cannot be shown');
    await expect(request('stx_signTransaction', { transactionHex: '00ff' })).rejects.toThrow(
      'cannot be shown'
    );
    await expect(request('personal_sign', ['hello', stranger])).rejects.toThrow('does not belong');
    await expect(request('personal_sign', [`0x${'f1'.repeat(32)}`, address])).rejects.toThrow(
      'readable text'
    );
    expect(router.listPendingApprovals()).toEqual([]);
  });

  it('accepts decimal, 0x-hex, and large uint256 serialised chainIds in eth_signTypedData_v4', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://stackr.ie');
    const { address } = await signer.getAccount('eth', 0);

    for (const chainId of ['1', '0xa4b1', '90071992547409930']) {
      const typedDataJson = JSON.stringify({
        domain: {
          name: 'TestApp',
          version: '1',
          chainId,
          verifyingContract: '0x0000000000000000000000000000000000000000',
        },
        types: {
          Ping: [{ name: 'note', type: 'string' }],
        },
        primaryType: 'Ping',
        message: { note: 'ok' },
      });

      const pendingPromise = router.handleRpc({
        origin: 'https://stackr.ie',
        method: 'eth_signTypedData_v4',
        params: [address, typedDataJson],
      });
      await new Promise((r) => setTimeout(r, 10));
      const approvals = router.listPendingApprovals();
      expect(approvals).toHaveLength(1);
      const first = approvals[0];
      if (first === undefined) throw new Error('expected approval');
      await router.resolveApproval(first.id, true);

      const sig = await pendingPromise;
      expect(typeof sig).toBe('string');
      expect(String(sig)).toMatch(/^0x[0-9a-f]{130}$/);
    }
  });
});
