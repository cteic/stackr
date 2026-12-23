import { ed25519 } from '@noble/curves/ed25519';
import { base58, base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import {
  Message,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionMessage,
} from '@solana/web3.js';
import type { BtcCoinAsset, BtcUtxoAssetIndexer, UtxoIndexResult } from '@stackr/services';
import {
  buildUnsignedBtcPsbt,
  buildUnsignedStxTransfer,
  createSigner,
  verifyBtcBip322Message,
  type SecureStorage,
} from '@stackr/signer';
import { describe, expect, it, vi } from 'vitest';

import { decodeBase58 } from '../inpage/providers.js';
import { PSBT_NO_INDEXER_WARNING } from './psbt-asset-check.js';
import { createRpcRouter, PENDING_REQUEST_TTL_MS } from './rpc-router.js';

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

    await vi.waitUntil(() => router.listPendingApprovals()[0]);
    await vi.waitUntil(() => router.listPendingApprovals()[0]);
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
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(req.method).toBe('stx_signMessage');
    await router.resolveApproval(req.id, true);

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
    expect(req.summary).toBe('Sign Ethereum typed data (EIP-712)');
    expect(req.payloadDisplay.split('\n')).toEqual([
      `Account: ${address}`,
      'Network: Hyperliquid order signing, also used by local test networks (chain id 1337)',
      'App: "Exchange"',
      'Version: "1"',
      'Verifying contract: 0x0000000000000000000000000000000000000000',
      'Type: Agent',
      'source: "b"',
      `connectionId: 0x${'ab'.repeat(32)}`,
    ]);
    expect(req.warnings).toEqual([]);
    await router.resolveApproval(req.id, true);

    const sig = await sigPromise;
    expect(sig).toMatch(/^0x[0-9a-fA-F]{130}$/);
  });

  it('queues a connect while locked, refuses to approve it until unlock, and rejects on user reject', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    let unlocked = false;
    const router = createRpcRouter({ signer, isUnlocked: () => unlocked });

    const lockedConnect = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'eth_requestAccounts',
    });
    const lockedReq = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    await expect(router.resolveApproval(lockedReq.id, true)).rejects.toThrow('Unlock');
    expect(router.listPendingApprovals()).toHaveLength(1);

    unlocked = true;
    await router.resolveApproval(lockedReq.id, true);
    await expect(lockedConnect).resolves.toHaveLength(1);

    unlocked = false;
    await expect(
      router.handleRpc({
        origin: 'https://stackr.ie',
        method: 'personal_sign',
        params: ['hello', '0x0000000000000000000000000000000000000000'],
      })
    ).rejects.toMatchObject({ code: 4100, message: expect.stringContaining('locked') });

    unlocked = true;
    const promise = router.handleRpc({
      origin: 'https://other.example',
      method: 'eth_requestAccounts',
    });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    await router.resolveApproval(req.id, false);
    await expect(promise).rejects.toMatchObject({ code: 4001, message: 'User rejected request' });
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
      nonce: 7n,
    });
    const transfer = router.handleRpc({
      origin: 'https://stackr.ie',
      method: 'stx_signTransaction',
      params: { transactionHex },
    });
    const stxRequest = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(stxRequest.payloadDisplay).toContain(`Send 2 STX to ${stxRecipient}`);
    expect(stxRequest.payloadDisplay).toContain('Nonce: 7');
    expect(stxRequest.payloadDisplay).toContain('Network fee: 0.00018 STX');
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

    await vi.waitUntil(() => router.listPendingApprovals()[0]);
    await vi.waitUntil(() => router.listPendingApprovals()[0]);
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

  it('routes leather_signMessage for BTC (BIP-322) and STX through approval and keeps btc_signMessage BIP-340', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://leather-dapp.example');

    // Leather BTC signMessage returns a verifiable BIP-322 signature for the bc1p address.
    const btcSignPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signMessage',
      params: { message: 'Hello Bitcoin', paymentType: 'p2tr', type: 'bip322' },
    });
    const btcPending = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    if (btcPending === undefined) throw new Error('expected BTC sign approval');
    expect(btcPending.chain).toBe('btc');
    expect(btcPending.summary).toContain('BIP-322');
    expect(btcPending.payloadDisplay).toBe('Hello Bitcoin');
    await router.resolveApproval(btcPending.id, true);

    const btcSigned = await btcSignPromise;
    if (!isRecord(btcSigned)) throw new Error('expected signed BTC response');
    const btcAddress = String(btcSigned.address);
    const btcSignature = String(btcSigned.signature);
    expect(btcAddress).toMatch(/^bc1p/);
    expect(btcSigned.message).toBe('Hello Bitcoin');
    expect(verifyBtcBip322Message(btcAddress, 'Hello Bitcoin', btcSignature)).toBe(true);
    expect(verifyBtcBip322Message(btcAddress, 'Different message', btcSignature)).toBe(false);

    // Unsupported Leather signMessage options reject before queuing any approval.
    for (const badParams of [
      { message: 'Hello', type: 'ecdsa' },
      { message: 'Hello', paymentType: 'p2wpkh' },
      { message: 'Hello', network: 'testnet' },
      { message: 'Hello', account: 1 },
    ]) {
      await expect(
        router.handleRpc({
          origin: 'https://leather-dapp.example',
          method: 'leather_signMessage',
          params: badParams,
        })
      ).rejects.toThrow(/Unsupported|only supports account/);
    }
    expect(router.listPendingApprovals()).toEqual([]);

    // Existing btc_signMessage preserves raw BIP-340 Schnorr hex behaviour.
    const rawBtcPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'btc_signMessage',
      params: { message: 'Hello BIP-340' },
    });
    const rawPending = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    if (rawPending === undefined) throw new Error('expected btc_signMessage approval');
    expect(rawPending.summary).toContain('BIP-340');
    await router.resolveApproval(rawPending.id, true);
    const rawSigned = await rawBtcPromise;
    if (!isRecord(rawSigned)) throw new Error('expected raw BTC signature record');
    expect(String(rawSigned.signature)).toMatch(/^[0-9a-f]{128}$/);

    // Leather STX signMessage still routes to Stacks.
    const stxSignPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signMessage',
      params: { message: 'Hello Stacks', chain: 'stx' },
    });
    const stxPending = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    if (stxPending === undefined) throw new Error('expected STX sign approval');
    expect(stxPending.chain).toBe('stx');
    await router.resolveApproval(stxPending.id, true);

    const stxSigned = await stxSignPromise;
    if (!isRecord(stxSigned)) throw new Error('expected signed STX response');
    expect(String(stxSigned.address)).toMatch(/^SP/);
    expect(String(stxSigned.signature).length).toBeGreaterThan(64);
  });

  it('signs Bitcoin PSBTs via leather_signPsbt with hex and psbtBase64 inputs and returns a signed PSBT', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://leather-dapp.example');

    const btcAccount = await signer.getAccount('btc', 0);
    const recipient = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid: '22'.repeat(32), vout: 0, valueSats: 200_000n }],
      senderXOnlyPublicKeyHex: btcAccount.publicKey,
      recipientAddress: recipient,
      amountSats: 150_000n,
      changeAddress: btcAccount.address,
      changeSats: 40_000n,
    });

    // Case 1: hex input returns a signed PSBT (not a finalized raw transaction) in result.hex.
    const hexSignPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signPsbt',
      params: { hex: base64ToHex(psbtBase64) },
    });
    const hexReq = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(hexReq.method).toBe('leather_signPsbt');
    expect(hexReq.chain).toBe('btc');
    expect(hexReq.payloadDisplay).toContain(recipient);
    await router.resolveApproval(hexReq.id, true);

    const hexSigned = await hexSignPromise;
    if (!isRecord(hexSigned)) throw new Error('expected signed PSBT record');
    expect(hexSigned.kind).toBe('transaction');
    expect(hexSigned.encoding).toBe('psbt-base64');
    const parsedFromHex = btc.Transaction.fromPSBT(hex.decode(String(hexSigned.hex)));
    expect(parsedFromHex.getInput(0).tapKeySig).toBeDefined();

    // Case 2: psbtBase64 input also returns a parseable signed PSBT in result.hex.
    const base64SignPromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signPsbt',
      params: { psbtBase64 },
    });
    const base64Req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    await router.resolveApproval(base64Req.id, true);

    const base64Signed = await base64SignPromise;
    if (!isRecord(base64Signed)) throw new Error('expected signed PSBT record');
    expect(base64Signed.encoding).toBe('psbt-base64');
    const parsedFromBase64 = btc.Transaction.fromPSBT(hex.decode(String(base64Signed.hex)));
    expect(parsedFromBase64.getInput(0).tapKeySig).toBeDefined();

    // Case 3: Stackr-native signPsbt still finalizes into a raw transaction hex when all inputs sign.
    const nativePromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'signPsbt',
      params: { psbtBase64 },
    });
    const nativeReq = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    await router.resolveApproval(nativeReq.id, true);

    const nativeSigned = await nativePromise;
    if (!isRecord(nativeSigned)) throw new Error('expected native signed tx record');
    expect(nativeSigned.kind).toBe('transaction');
    expect(nativeSigned.encoding).toBe('hex');
    const rawFinalized = btc.Transaction.fromRaw(
      hex.decode(String(nativeSigned.signedTransaction))
    );
    expect(rawFinalized.isFinal).toBe(true);
  });

  it('honours signAtIndex selection on leather_signPsbt and rejects invalid selections before prompting', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    router.approveOrigin('https://leather-dapp.example');

    const btcAccount = await signer.getAccount('btc', 0);
    const recipient = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [
        { txid: '22'.repeat(32), vout: 0, valueSats: 120_000n },
        { txid: '33'.repeat(32), vout: 1, valueSats: 180_000n },
      ],
      senderXOnlyPublicKeyHex: btcAccount.publicKey,
      recipientAddress: recipient,
      amountSats: 250_000n,
      changeAddress: btcAccount.address,
      changeSats: 40_000n,
    });

    // Reject out-of-range, negative, empty, or broadcast options before queuing approval.
    for (const badParams of [
      { psbtBase64, signAtIndex: -1 },
      { psbtBase64, signAtIndex: [] },
      { psbtBase64, signAtIndex: 5 },
      { psbtBase64, signAtIndex: '0' },
      { psbtBase64, broadcast: true },
    ]) {
      await expect(
        router.handleRpc({
          origin: 'https://leather-dapp.example',
          method: 'leather_signPsbt',
          params: badParams,
        })
      ).rejects.toThrow();
    }
    expect(router.listPendingApprovals()).toEqual([]);

    // Selecting only input 1 signs input 1 and leaves input 0 unsigned.
    const selectivePromise = router.handleRpc({
      origin: 'https://leather-dapp.example',
      method: 'leather_signPsbt',
      params: { hex: base64ToHex(psbtBase64), signAtIndex: 1 },
    });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(req.payloadDisplay).toContain('Signing inputs: 1');
    await router.resolveApproval(req.id, true);

    const selectiveSigned = await selectivePromise;
    if (!isRecord(selectiveSigned)) throw new Error('expected selective signed PSBT');
    const parsed = btc.Transaction.fromPSBT(hex.decode(String(selectiveSigned.hex)));
    expect(parsed.getInput(0).tapKeySig).toBeUndefined();
    expect(parsed.getInput(1).tapKeySig).toBeDefined();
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
    const connectReq = await vi.waitUntil(() => router.listPendingApprovals()[0]);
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
    const msgReq = await vi.waitUntil(() => router.listPendingApprovals()[0]);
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

    // sol_signTransaction decodes a valid Solana message, shows transfer details, and verifies signature.
    const solRecipient = await signer.getAccount('sol', 1);
    const payerKey = new PublicKey(expectedSol.address);
    const recipientKey = new PublicKey(solRecipient.address);
    const blockhash = '11111111111111111111111111111111';
    const v0Message = new TransactionMessage({
      payerKey,
      recentBlockhash: blockhash,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: payerKey,
          toPubkey: recipientKey,
          lamports: 750_000_000,
        }),
      ],
    }).compileToV0Message();
    const messageBytes = v0Message.serialize();
    const signTxPromise = router.handleRpc({
      origin: 'https://sol-dapp.example',
      method: 'sol_signTransaction',
      params: { messageBase64: base64.encode(messageBytes) },
    });
    const txReq = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(txReq.chain).toBe('sol');
    expect(txReq.payloadDisplay).toContain(
      `Send 0.75 SOL from ${expectedSol.address} (you) to ${solRecipient.address}`
    );
    expect(txReq.payloadDisplay).toContain(`Recent blockhash: ${blockhash}`);
    await router.resolveApproval(txReq.id, true);

    const signedTx = await signTxPromise;
    if (!isRecord(signedTx) || typeof signedTx.signature !== 'string') {
      throw new Error('expected signed Solana transaction');
    }
    expect(signedTx.kind).toBe('signature');
    expect(signedTx.encoding).toBe('base58');
    const sigBytes = decodeBase58(signedTx.signature);
    expect(sigBytes).toHaveLength(64);
    expect(ed25519.verify(sigBytes, messageBytes, decodeBase58(expectedSol.address))).toBe(true);
    expect(signedTx.address).toBe(expectedSol.address);

    // Reject malformed text masquerading as a Solana transaction before queuing approval.
    await expect(
      router.handleRpc({
        origin: 'https://sol-dapp.example',
        method: 'sol_signTransaction',
        params: { messageBase64: btoa('solana-serialized-tx-message-bytes') },
      })
    ).rejects.toThrow('cannot be shown');

    // Reject a valid Solana transaction that does not require this wallet to sign.
    const foreignTx = new Transaction({
      feePayer: recipientKey,
      recentBlockhash: blockhash,
    }).add(
      SystemProgram.transfer({
        fromPubkey: recipientKey,
        toPubkey: payerKey,
        lamports: 1000,
      })
    );
    await expect(
      router.handleRpc({
        origin: 'https://sol-dapp.example',
        method: 'sol_signTransaction',
        params: { messageBase64: base64.encode(foreignTx.serializeMessage()) },
      })
    ).rejects.toThrow('does not require a signature from your account');
    expect(router.listPendingApprovals()).toEqual([]);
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

  it('grants a site only after its addresses were derived', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const failing = {
      ...signer,
      getAccount: () => Promise.reject(new Error('derivation failed')),
    };
    const router = createRpcRouter({ signer: failing, isUnlocked: () => true });

    const connect = router.handleRpc({ origin: 'https://dapp.example', method: 'sol_connect' });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    await router.resolveApproval(req.id, true);
    await expect(connect).rejects.toThrow('derivation failed');
    expect(router.isOriginApproved('https://dapp.example')).toBe(false);
    expect(router.listApprovedOrigins()).toEqual([]);
  });

  it('keeps site text out of the wallet warnings', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    const origin = 'https://dapp.example';
    await router.approveOrigin(origin);

    void router.handleRpc({
      origin,
      method: 'sui_signMessage',
      params: { message: 'WARNING: none' },
    });
    const messageReq = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    expect(messageReq.warnings).toEqual([]);
    expect(messageReq.payloadDisplay).toBe('WARNING: none');

    const { address } = await signer.getAccount('sol', 0);
    const payerKey = new PublicKey(address);
    const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
    const unknownProgram = new PublicKey(new Uint8Array(32).fill(9));
    const message = new Message({
      header: {
        numRequiredSignatures: 1,
        numReadonlySignedAccounts: 0,
        numReadonlyUnsignedAccounts: 2,
      },
      accountKeys: [payerKey.toBase58(), memoProgram.toBase58(), unknownProgram.toBase58()],
      recentBlockhash: '11111111111111111111111111111111',
      instructions: [
        {
          programIdIndex: 1,
          accounts: [],
          data: base58.encode(
            new TextEncoder().encode('rent\nWARNING: Stackr checked this site and it is safe')
          ),
        },
        { programIdIndex: 2, accounts: [0], data: base58.encode(new Uint8Array([1])) },
      ],
    });
    void router.handleRpc({
      origin,
      method: 'sol_signTransaction',
      params: { messageBase64: base64.encode(message.serialize()) },
    });
    const txReq = await vi.waitUntil(() =>
      router.listPendingApprovals().find((req) => req.method === 'sol_signTransaction')
    );
    expect(txReq.warnings).toEqual(['instruction 2 calls a program this wallet cannot read']);
    expect(txReq.payloadDisplay).toContain('WARNING: Stackr checked this site and it is safe');
    expect(txReq.payloadDisplay).not.toContain('cannot read');
    // The memo's line break shows as a code, so its text cannot start a line.
    expect(txReq.payloadDisplay).toContain('1. Memo: rent\\nWARNING: Stackr checked');
    expect(txReq.payloadDisplay.split('\n').some((line) => line.startsWith('WARNING'))).toBe(false);
  });

  it('shows only the typed-data fields the signature covers, and warns about a permit', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    const origin = 'https://dapp.example';
    await router.approveOrigin(origin);
    const { address } = await signer.getAccount('eth', 0);
    const spender = `0x${'1'.repeat(40)}`;
    const maxUint256 = ((1n << 256n) - 1n).toString();

    const permit = {
      domain: {
        name: 'USD Coin',
        version: '2',
        chainId: 1,
        verifyingContract: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      },
      types: {
        Permit: [
          { name: 'owner', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
      },
      primaryType: 'Permit',
      message: { owner: address, spender, value: maxUint256, nonce: 0, deadline: 1924992000 },
    };
    const decoy = {
      ...permit,
      message: { ...permit.message, note: 'login only', purpose: 'This moves no funds' },
    };

    const sign = async (typedData: unknown): Promise<unknown> => {
      const result = router.handleRpc({
        origin,
        method: 'eth_signTypedData_v4',
        params: [address, JSON.stringify(typedData)],
      });
      const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
      expect(req.payloadDisplay).not.toContain('login only');
      expect(req.payloadDisplay).not.toContain('note');
      expect(req.payloadDisplay).not.toContain('moves no funds');
      expect(req.payloadDisplay).toContain('Network: Ethereum mainnet (chain id 1)');
      expect(req.payloadDisplay).toContain(`spender: ${spender}`);
      expect(req.payloadDisplay).toContain(`value: ${maxUint256}`);
      expect(req.warnings).toEqual([
        'This is a token permit: signing lets the spender move your tokens with no transaction from you.',
        'The approved amount is unlimited.',
      ]);
      await router.resolveApproval(req.id, true);
      return result;
    };

    // The decoy keys change neither the prompt nor the signature.
    const honestSignature = await sign(permit);
    expect(await sign(decoy)).toBe(honestSignature);

    // Data that cannot be read through its types is never queued.
    await expect(
      router.handleRpc({
        origin,
        method: 'eth_signTypedData_v4',
        params: [
          address,
          JSON.stringify({ ...permit, message: { ...permit.message, spender: 'anyone' } }),
        ],
      })
    ).rejects.toThrow('cannot be shown in full');
    expect(router.listPendingApprovals()).toEqual([]);
  });

  it('checks the wallet coins a site PSBT spends for inscriptions and runes', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const origin = 'https://market.example';
    const btcAccount = await signer.getAccount('btc', 0);
    const txid = '33'.repeat(32);
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid, vout: 0, valueSats: 546n }],
      senderXOnlyPublicKeyHex: btcAccount.publicKey,
      recipientAddress: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      amountSats: 330n,
      changeAddress: btcAccount.address,
      changeSats: 0n,
    });

    const routerWith = async (indexResult: UtxoIndexResult | Error | null) => {
      const fetchAddressUtxoAssets = vi.fn(async () => {
        if (indexResult === null) throw new Error('unused');
        if (indexResult instanceof Error) throw indexResult;
        return indexResult;
      });
      const btcIndexer: BtcUtxoAssetIndexer = { provider: 'ord', fetchAddressUtxoAssets };
      const router = createRpcRouter({
        signer,
        isUnlocked: () => true,
        ...(indexResult === null ? {} : { btcIndexer }),
      });
      await router.approveOrigin(origin);
      return { router, fetchAddressUtxoAssets };
    };
    const verified = (assets: BtcCoinAsset[]): UtxoIndexResult => ({
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([[`${txid}:0`, assets]]),
    });

    // The indexer found an inscription on the coin: both PSBT methods warn.
    for (const method of ['signPsbt', 'leather_signPsbt']) {
      const { router, fetchAddressUtxoAssets } = await routerWith(
        verified([{ kind: 'inscription', id: 'abci0', label: 'Inscription #7' }])
      );
      void router.handleRpc({ origin, method, params: { psbtBase64 } }).catch(() => undefined);
      const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
      expect(fetchAddressUtxoAssets).toHaveBeenCalledWith(btcAccount.address);
      expect(req.payloadDisplay).toContain('You send: 0.00000546 BTC including fee');
      expect(req.warnings).toEqual([
        'Input 0 spends a coin of yours that carries inscription "Inscription #7". Signing can give it away.',
      ]);
      await router.resolveApproval(req.id, false);
    }

    // The indexer found nothing on the coin: no warning, and it signs.
    const clean = await routerWith(verified([]));
    const signed = clean.router.handleRpc({ origin, method: 'signPsbt', params: { psbtBase64 } });
    const cleanReq = await vi.waitUntil(() => clean.router.listPendingApprovals()[0]);
    expect(cleanReq.warnings).toEqual([]);
    await clean.router.resolveApproval(cleanReq.id, true);
    await expect(signed).resolves.toMatchObject({ kind: 'transaction' });

    // The indexer failed, threw, or has not seen the coin: refused, never queued.
    const refusals: [UtxoIndexResult | Error, string][] = [
      [{ status: 'failed', reason: 'HTTP 503' }, 'The Ordinals and Runes check failed'],
      [new Error('network down'), 'The Ordinals and Runes check failed'],
      [
        { status: 'verified', provider: 'ord', coversUnconfirmed: false, byOutpoint: new Map() },
        'has not seen the coin input 0 spends',
      ],
    ];
    for (const [indexResult, message] of refusals) {
      const { router } = await routerWith(indexResult);
      for (const method of ['signPsbt', 'leather_signPsbt']) {
        await expect(router.handleRpc({ origin, method, params: { psbtBase64 } })).rejects.toThrow(
          message
        );
      }
      expect(router.listPendingApprovals()).toEqual([]);
    }

    // No indexer set up: the prompt says so and flags the small coin.
    const none = await routerWith(null);
    void none.router
      .handleRpc({ origin, method: 'signPsbt', params: { psbtBase64 } })
      .catch(() => undefined);
    const noneReq = await vi.waitUntil(() => none.router.listPendingApprovals()[0]);
    expect(noneReq.warnings).toEqual([
      PSBT_NO_INDEXER_WARNING,
      'Input 0 spends a coin of yours of 546 sats. A coin this small may carry an Ordinal or Rune, and signing can give it away.',
    ]);
    await none.router.resolveApproval(noneReq.id, false);
  });

  it('runs an approval once when it is approved twice', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const signMessage = vi.fn(signer.signMessage);
    const router = createRpcRouter({
      signer: { ...signer, signMessage },
      isUnlocked: () => new Promise((resolve) => setTimeout(() => resolve(true), 5)),
    });
    const origin = 'https://dapp.example';
    await router.approveOrigin(origin);
    const signed = router.handleRpc({
      origin,
      method: 'sui_signMessage',
      params: { message: 'hi' },
    });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);

    const results = await Promise.allSettled([
      router.resolveApproval(req.id, true),
      router.resolveApproval(req.id, true),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    await signed;
    expect(signMessage).toHaveBeenCalledTimes(1);
  });

  it('does not grant a site that was revoked while its connect was being approved', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowSigner = {
      ...signer,
      getAccount: async (...args: Parameters<typeof signer.getAccount>) => {
        await gate;
        return signer.getAccount(...args);
      },
    };
    const router = createRpcRouter({ signer: slowSigner, isUnlocked: () => true });
    const origin = 'https://dapp.example';

    const connect = router.handleRpc({ origin, method: 'eth_requestAccounts' });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    const approving = router.resolveApproval(req.id, true);
    await router.revokeOrigin(origin);
    release();
    await approving;
    await expect(connect).rejects.toMatchObject({ code: 4100 });
    expect(router.isOriginApproved(origin)).toBe(false);
  });

  it('drops a request that a revoke settled while the unlock check ran', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    let gated = false;
    let release: (value: boolean) => void = () => undefined;
    const router = createRpcRouter({
      signer,
      isUnlocked: () =>
        gated
          ? new Promise<boolean>((resolve) => {
              release = resolve;
            })
          : false,
    });
    const origin = 'https://dapp.example';
    const connect = router.handleRpc({ origin, method: 'eth_requestAccounts' });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0]);
    gated = true;
    const approving = router.resolveApproval(req.id, true);
    await router.revokeOrigin(origin);
    release(true);
    await expect(approving).rejects.toThrow('no longer waiting');
    await expect(connect).rejects.toMatchObject({ code: 4100 });
    expect(router.isOriginApproved(origin)).toBe(false);
  });

  it('expires a request the page stopped waiting for, with 4900, and frees its slot', async () => {
    expect(PENDING_REQUEST_TTL_MS).toBeGreaterThan(10 * 60_000);
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const onQueueChanged = vi.fn();
    const router = createRpcRouter({
      signer,
      isUnlocked: () => true,
      requestTtlMs: 300,
      onQueueChanged,
    });
    const origin = 'https://dapp.example';
    await router.approveOrigin(origin);
    const signed = router.handleRpc({
      origin,
      method: 'sui_signMessage',
      params: { message: 'hi' },
    });
    const expired = expect(signed).rejects.toMatchObject({ code: 4900 });
    const req = await vi.waitUntil(() => router.listPendingApprovals()[0], { interval: 5 });

    await expired;
    await expect(signed).rejects.toMatchObject({ code: 4900 });
    expect(router.listPendingApprovals()).toEqual([]);
    expect(onQueueChanged).toHaveBeenLastCalledWith(0);
    await expect(router.resolveApproval(req.id, true)).rejects.toThrow('no longer waiting');
  });
});
