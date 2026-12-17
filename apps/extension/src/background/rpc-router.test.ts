import {
  buildUnsignedBtcPsbt,
  buildUnsignedStxTransfer,
  createSigner,
  type SecureStorage,
} from '@stackr/signer';
import { describe, expect, it, vi } from 'vitest';

import { decodeBase58 } from '../inpage/providers.js';
import { createRpcRouter } from './rpc-router.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function base64ToHex(value: string): string {
  const binary = atob(value);
  let out = '';
  for (let i = 0; i < binary.length; i += 1) {
    out += binary.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return out;
}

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

  it('gates leather_getAddresses behind approval and returns BTC p2tr + STX addresses', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });

    const pendingPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_getAddresses',
    });

    const pending = router.listPendingApprovals();
    expect(pending).toHaveLength(1);
    const first = pending[0];
    if (first === undefined) throw new Error('expected pending approval');
    expect(first.method).toBe('leather_getAddresses');
    expect(first.chain).toBe('btc');

    await router.resolveApproval(first.id, true);
    const response = await pendingPromise;
    if (!isRecord(response) || !Array.isArray(response.addresses)) {
      throw new Error('expected addresses array');
    }

    expect(response.addresses).toHaveLength(2);
    const btcEntry = response.addresses[0];
    const stxEntry = response.addresses[1];
    if (!isRecord(btcEntry) || !isRecord(stxEntry)) {
      throw new Error('expected address records');
    }
    expect(btcEntry.symbol).toBe('BTC');
    expect(btcEntry.type).toBe('p2tr');
    expect(String(btcEntry.address)).toMatch(/^bc1p/);
    expect(typeof btcEntry.derivationPath).toBe('string');
    expect(stxEntry.symbol).toBe('STX');
    expect(String(stxEntry.address)).toMatch(/^SP/);
    expect(typeof stxEntry.derivationPath).toBe('string');

    // Subsequent stx_getAddresses resolves immediately for the approved origin.
    const stxOnly = await router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'stx_getAddresses',
    });
    if (!isRecord(stxOnly) || !Array.isArray(stxOnly.addresses)) {
      throw new Error('expected stx addresses array');
    }
    expect(stxOnly.addresses).toHaveLength(1);
    expect(router.listPendingApprovals()).toEqual([]);
  });

  it('routes leather_signMessage for BTC and STX through the approval queue', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://leather-dapp.example');

    const btcSignPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signMessage',
      params: { message: 'Hello Bitcoin' },
    });
    const btcPending = router.listPendingApprovals()[0];
    if (btcPending === undefined) throw new Error('expected BTC sign approval');
    expect(btcPending.chain).toBe('btc');
    expect(btcPending.payloadDisplay).toBe('Hello Bitcoin');
    await router.resolveApproval(btcPending.id, true);

    const btcSigned = await btcSignPromise;
    if (!isRecord(btcSigned)) throw new Error('expected signed BTC response');
    expect(String(btcSigned.address)).toMatch(/^bc1p/);
    expect(btcSigned.message).toBe('Hello Bitcoin');
    expect(String(btcSigned.signature)).toMatch(/^[0-9a-f]{128}$/);

    const stxSignPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signMessage',
      params: { message: 'Hello Stacks', chain: 'stx' },
    });
    const stxPending = router.listPendingApprovals()[0];
    if (stxPending === undefined) throw new Error('expected STX sign approval');
    expect(stxPending.chain).toBe('stx');
    await router.resolveApproval(stxPending.id, true);

    const stxSigned = await stxSignPromise;
    if (!isRecord(stxSigned)) throw new Error('expected signed STX response');
    expect(String(stxSigned.address)).toMatch(/^SP/);
    expect(String(stxSigned.signature).length).toBeGreaterThan(64);
  });

  it('signs Bitcoin PSBTs via leather_signPsbt (hex and base64) after approval', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://leather-dapp.example');

    const btc = await signer.getAccount('btc', 0);
    const recipient = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid: '22'.repeat(32), vout: 0, valueSats: 200_000n }],
      senderXOnlyPublicKeyHex: btc.publicKey,
      recipientAddress: recipient,
      amountSats: 150_000n,
      changeAddress: btc.address,
      changeSats: 40_000n,
    });

    const signPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signPsbt',
      params: { hex: base64ToHex(psbtBase64) },
    });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(req.method).toBe('leather_signPsbt');
    expect(req.chain).toBe('btc');
    expect(req.payloadDisplay).toContain(recipient);
    await router.resolveApproval(req.id, true);

    const signed = await signPromise;
    if (!isRecord(signed)) throw new Error('expected signed PSBT record');
    expect(signed.kind).toBe('transaction');
    expect(typeof signed.signedTransaction).toBe('string');
    expect(String(signed.hex)).toMatch(/^[0-9a-f]+$/);
  });

  it('supports sol_connect interactive approval and onlyIfTrusted silent reconnection', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });

    // Silent onlyIfTrusted connect fails without queuing approval when unconnected.
    await expect(
      router.handleRpc({
        origin: 'https://sol-dapp.example',
        method: 'sol_connect',
        params: { onlyIfTrusted: true },
      })
    ).rejects.toThrow('not trusted');
    expect(router.listPendingApprovals()).toEqual([]);

    // Interactive sol_connect queues approval and returns Solana address on approval.
    const connectPromise = router.handleRpc({
      origin: 'https://sol-dapp.example',
      method: 'sol_connect',
    });
    const connectReq = router.listPendingApprovals()[0];
    if (connectReq === undefined) throw new Error('expected sol_connect approval');
    expect(connectReq.chain).toBe('sol');
    await router.resolveApproval(connectReq.id, true);

    const connected = await connectPromise;
    if (!isRecord(connected)) throw new Error('expected Solana connect payload');
    const expectedSol = await signer.getAccount('sol', 0);
    expect(connected.address).toBe(expectedSol.address);
    expect(connected.publicKey).toBe(expectedSol.publicKey);

    // Silent onlyIfTrusted connect now succeeds immediately.
    const trusted = await router.handleRpc({
      origin: 'https://sol-dapp.example',
      method: 'sol_connect',
      params: { onlyIfTrusted: true },
    });
    expect(trusted).toEqual({ address: expectedSol.address, publicKey: expectedSol.publicKey });
  });

  it('signs Solana messages and transactions through the approval queue', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://sol-dapp.example');
    const expectedSol = await signer.getAccount('sol', 0);

    // sol_signMessage requires approval and returns a 64-byte base58 ed25519 signature.
    const signMsgPromise = router.handleRpc({
      origin: 'https://sol-dapp.example',
      method: 'sol_signMessage',
      params: { message: 'Sign in with Solana' },
    });
    const msgReq = router.listPendingApprovals()[0];
    if (msgReq === undefined) throw new Error('expected sol_signMessage approval');
    expect(msgReq.chain).toBe('sol');
    expect(msgReq.payloadDisplay).toBe('Sign in with Solana');
    await router.resolveApproval(msgReq.id, true);

    const signedMsg = await signMsgPromise;
    if (!isRecord(signedMsg) || typeof signedMsg.signature !== 'string') {
      throw new Error('expected signed Solana message');
    }
    expect(decodeBase58(signedMsg.signature)).toHaveLength(64);
    expect(signedMsg.address).toBe(expectedSol.address);

    // sol_signTransaction validates base64, requires approval, and returns detached signature.
    const sampleMessageBase64 = btoa('solana-serialized-tx-message-bytes');
    const signTxPromise = router.handleRpc({
      origin: 'https://sol-dapp.example',
      method: 'sol_signTransaction',
      params: { messageBase64: sampleMessageBase64 },
    });
    const txReq = router.listPendingApprovals()[0];
    if (txReq === undefined) throw new Error('expected sol_signTransaction approval');
    expect(txReq.chain).toBe('sol');
    expect(txReq.payloadDisplay).toContain('34 bytes');
    await router.resolveApproval(txReq.id, true);

    const signedTx = await signTxPromise;
    if (!isRecord(signedTx) || typeof signedTx.signature !== 'string') {
      throw new Error('expected signed Solana transaction');
    }
    expect(signedTx.kind).toBe('signature');
    expect(signedTx.encoding).toBe('base58');
    expect(decodeBase58(signedTx.signature)).toHaveLength(64);
    expect(signedTx.address).toBe(expectedSol.address);
  });

  it('rejects signing from unauthorized origins and non-HTTPS non-loopback origins', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });

    for (const method of [
      'leather_signMessage',
      'leather_signPsbt',
      'sol_signMessage',
      'sol_signTransaction',
    ]) {
      await expect(
        router.handleRpc({
          origin: 'https://unconnected.example',
          method,
          params: { message: 'test', messageBase64: 'AQID', psbtBase64: 'AQID' },
        })
      ).rejects.toThrow('is not connected');
    }

    for (const badOrigin of [
      'http://evil.example',
      'http://localhost.evil.example',
      'http://127.0.0.1.evil.example',
      'javascript:alert(1)',
      'https://stackr.ie/path',
    ]) {
      await expect(router.handleRpc({ origin: badOrigin, method: 'eth_chainId' })).rejects.toThrow(
        'unverified or non-HTTPS origin'
      );
    }

    // Loopback origins (localhost and 127.0.0.1 with ephemeral ports) are accepted.
    await expect(
      router.handleRpc({ origin: 'http://127.0.0.1:41234', method: 'eth_chainId' })
    ).resolves.toBe('0x1');
    await expect(
      router.handleRpc({ origin: 'http://localhost:3000', method: 'eth_chainId' })
    ).resolves.toBe('0x1');

    // Invalid sol_signTransaction payload is rejected before queuing.
    router.approveOrigin('https://sol-dapp.example');
    await expect(
      router.handleRpc({
        origin: 'https://sol-dapp.example',
        method: 'sol_signTransaction',
        params: { messageBase64: 'not valid base64!!!' },
      })
    ).rejects.toThrow('valid base64');
    expect(router.listPendingApprovals()).toEqual([]);
  });
});
