import { ed25519 } from '@noble/curves/ed25519';
import { base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  buildUnsignedBtcPsbt,
  createSigner,
  verifyBtcBip322Message,
  type SecureStorage,
} from '@stackr/signer';
import { describe, expect, it, vi } from 'vitest';

import { createRpcRouter } from '../background/rpc-router.js';
import {
  announceEip6963Provider,
  createEthereumProvider,
  createLeatherProvider,
  createSolanaProvider,
  createStackrRpcProvider,
  createStackrSolanaProvider,
  createSuiProvider,
  decodeBase58,
  installWindowProviders,
  STACKR_ICON_DATA_URI,
  STACKR_RDNS,
  STACKR_WALLET_NAME,
  type Eip6963ProviderDetail,
  type StackrNamespace,
  type WindowProviderHost,
} from './providers.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_ORIGIN = 'https://dapp.example';
const SAMPLE_BLOCKHASH = '11111111111111111111111111111111';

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCustomEventWithDetail(event: Event): event is CustomEvent<Eip6963ProviderDetail> {
  return 'detail' in event;
}

class FakeBrowserWindow extends EventTarget implements WindowProviderHost {
  readonly location = { origin: TEST_ORIGIN };
  stackr?: StackrNamespace;
  ethereum?: unknown;
  LeatherProvider?: unknown;
  phantom?: unknown;
  btc?: unknown;
  StacksProvider?: unknown;

  constructor(
    private readonly handleRequest: (method: string, params: unknown) => Promise<unknown>
  ) {
    super();
  }

  postMessage(payload: unknown, _targetOrigin: string): void {
    if (
      !isRecord(payload) ||
      payload.source !== 'stackr-inpage' ||
      typeof payload.id !== 'string' ||
      typeof payload.method !== 'string'
    ) {
      return;
    }
    const id = payload.id;
    const method = payload.method;
    const params = payload.params;
    void this.handleRequest(method, params)
      .then((result) => {
        this.dispatchContentResponse({ source: 'stackr-content', id, ok: true, result });
      })
      .catch((err: unknown) => {
        this.dispatchContentResponse({
          source: 'stackr-content',
          id,
          ok: false,
          error: err instanceof Error ? err.message : 'Request failed',
        });
      });
  }

  private dispatchContentResponse(data: Record<string, unknown>): void {
    const event = new Event('message');
    Object.defineProperty(event, 'source', { value: this });
    Object.defineProperty(event, 'data', { value: data });
    this.dispatchEvent(event);
  }
}

describe('EIP-6963 Ethereum provider discovery', () => {
  it('announces frozen Stackr Wallet metadata on load and on eip6963:requestProvider', () => {
    const target = new EventTarget();
    const provider = createEthereumProvider(async () => '0x1');
    const announcements: Eip6963ProviderDetail[] = [];

    target.addEventListener('eip6963:announceProvider', (event) => {
      if (isCustomEventWithDetail(event)) {
        announcements.push(event.detail);
      }
    });

    const handle = announceEip6963Provider(target, provider);
    expect(announcements).toHaveLength(1);

    const first = announcements[0];
    if (first === undefined) throw new Error('expected initial EIP-6963 announcement');
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.info)).toBe(true);
    expect(first.info.rdns).toBe(STACKR_RDNS);
    expect(first.info.name).toBe(STACKR_WALLET_NAME);
    expect(first.info.icon).toBe(STACKR_ICON_DATA_URI);
    expect(first.info.icon.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(first.info.uuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(first.provider).toBe(provider);

    target.dispatchEvent(new Event('eip6963:requestProvider'));
    expect(announcements).toHaveLength(2);
    expect(announcements[1]).toBe(first);

    handle.dispose();
    target.dispatchEvent(new Event('eip6963:requestProvider'));
    expect(announcements).toHaveLength(2);
  });

  it('installs window.stackr providers from the inpage entry point and deduplicates accountsChanged', async () => {
    let currentAccounts = ['0x0000000000000000000000000000000000000001'];
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({
      signer,
      isUnlocked: () => true,
      onApprovalQueued: () => {
        for (const pending of router.listPendingApprovals()) {
          void router.resolveApproval(pending.id, true);
        }
      },
    });
    router.approveOrigin(TEST_ORIGIN);

    const fakeWindow = new FakeBrowserWindow(async (method, params) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
        return currentAccounts;
      }
      return router.handleRpc({ origin: TEST_ORIGIN, method, params });
    });

    const announcements: Eip6963ProviderDetail[] = [];
    fakeWindow.addEventListener('eip6963:announceProvider', (event) => {
      if (isCustomEventWithDetail(event)) {
        announcements.push(event.detail);
      }
    });

    vi.resetModules();
    vi.stubGlobal('window', fakeWindow);
    try {
      await import('./index.js');

      const stackr = fakeWindow.stackr;
      if (stackr === undefined) {
        throw new Error('expected inpage entry point to install window.stackr');
      }

      // EIP-6963 announcement references the installed window.stackr.ethereum provider.
      expect(announcements).toHaveLength(1);
      expect(announcements[0]?.provider).toBe(stackr.ethereum);
      expect(fakeWindow.ethereum).toBe(stackr.ethereum);

      // Exercise accountsChanged deduplication, throwing-listener isolation, and removal on installed provider.
      const seen: unknown[] = [];
      const listener = (accounts: unknown): void => {
        seen.push(accounts);
      };
      stackr.ethereum.on('accountsChanged', () => {
        throw new Error('dApp listener exploded');
      });
      stackr.ethereum.on('accountsChanged', listener);

      await stackr.ethereum.request({ method: 'eth_requestAccounts' });
      await stackr.ethereum.request({ method: 'eth_accounts' });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toEqual(['0x0000000000000000000000000000000000000001']);

      currentAccounts = ['0x0000000000000000000000000000000000000002'];
      await stackr.ethereum.request({ method: 'eth_accounts' });
      expect(seen).toHaveLength(2);

      stackr.ethereum.removeListener('accountsChanged', listener);
      currentAccounts = [];
      await stackr.ethereum.request({ method: 'eth_accounts' });
      expect(seen).toHaveLength(2);

      // Verify existing window.stackr.{btc,stacks,solana} contracts remain intact.
      const btcAddresses = await stackr.btc.request('btc_getAddresses');
      if (!isRecord(btcAddresses) || !Array.isArray(btcAddresses.addresses)) {
        throw new Error('expected unwrapped addresses from window.stackr.btc');
      }
      expect(btcAddresses.addresses).toHaveLength(1);

      const stxAddresses = await stackr.stacks.request('stx_getAddresses');
      if (!isRecord(stxAddresses) || !Array.isArray(stxAddresses.addresses)) {
        throw new Error('expected unwrapped addresses from window.stackr.stacks');
      }
      expect(stxAddresses.addresses).toHaveLength(1);

      const solAddr = await stackr.solana.getAddress();
      const expectedSol = await signer.getAccount('sol', 0);
      expect(solAddr).toEqual({ address: expectedSol.address, publicKey: expectedSol.publicKey });

      const solMsg = await stackr.solana.signMessage('legacy-stackr-solana');
      if (!isRecord(solMsg) || typeof solMsg.signature !== 'string') {
        throw new Error('expected raw string signature from window.stackr.solana.signMessage');
      }
      expect(decodeBase58(solMsg.signature)).toHaveLength(64);

      // Compatibility providers are installed separately at Leather and Phantom globals.
      expect(fakeWindow.LeatherProvider).toBe(stackr.leather);
      expect(fakeWindow.btc).toBe(stackr.leather);
      expect(fakeWindow.StacksProvider).toBe(stackr.leather);
      expect(isRecord(fakeWindow.phantom) && fakeWindow.phantom.solana !== stackr.solana).toBe(
        true
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Leather-compatible BTC + STX provider', () => {
  it('forwards request params through the RPC router and wraps results in JSON-RPC 2.0', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({
      signer,
      isUnlocked: () => true,
      onApprovalQueued: () => {
        for (const pending of router.listPendingApprovals()) {
          void router.resolveApproval(pending.id, true);
        }
      },
    });
    router.approveOrigin(TEST_ORIGIN);

    const leather = createLeatherProvider(
      (method, params) => router.handleRpc({ origin: TEST_ORIGIN, method, params }),
      () => 'rpc-id-1'
    );

    const addrRes = await leather.request('getAddresses');
    expect(addrRes.jsonrpc).toBe('2.0');
    expect(addrRes.id).toBe('rpc-id-1');
    if (!isRecord(addrRes.result) || !Array.isArray(addrRes.result.addresses)) {
      throw new Error('expected Leather getAddresses result');
    }
    expect(addrRes.result.addresses).toHaveLength(2);

    // Different message params must produce different verifiable BIP-322 signatures.
    const sigResA = await leather.request('signMessage', { message: 'alpha-message' });
    const sigResB = await leather.request('signMessage', { message: 'beta-message' });
    if (!isRecord(sigResA.result) || !isRecord(sigResB.result)) {
      throw new Error('expected Leather signMessage results');
    }
    const btcAddr = String(sigResA.result.address);
    const sigA = String(sigResA.result.signature);
    const sigB = String(sigResB.result.signature);
    expect(sigA).not.toBe(sigB);
    expect(verifyBtcBip322Message(btcAddr, 'alpha-message', sigA)).toBe(true);
    expect(verifyBtcBip322Message(btcAddr, 'beta-message', sigB)).toBe(true);
    expect(verifyBtcBip322Message(btcAddr, 'beta-message', sigA)).toBe(false);

    // PSBT hex param must produce a real signed PSBT parseable by btc.Transaction.fromPSBT.
    const btcAccount = await signer.getAccount('btc', 0);
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid: '44'.repeat(32), vout: 0, valueSats: 250_000n }],
      senderXOnlyPublicKeyHex: btcAccount.publicKey,
      recipientAddress: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      amountSats: 200_000n,
      changeAddress: btcAccount.address,
      changeSats: 40_000n,
    });
    const signPsbtRes = await leather.request({
      method: 'signPsbt',
      params: { hex: hex.encode(base64.decode(psbtBase64)) },
    });
    expect(signPsbtRes.jsonrpc).toBe('2.0');
    if (!isRecord(signPsbtRes.result)) throw new Error('expected signed PSBT result');
    const parsedPsbt = btc.Transaction.fromPSBT(hex.decode(String(signPsbtRes.result.hex)));
    expect(parsedPsbt.getInput(0).tapKeySig).toBeDefined();

    // Stacks signMessage also forwards the message param through the router.
    const stxSignRes = await leather.request('stx_signMessage', { message: 'sip-018-check' });
    if (!isRecord(stxSignRes.result)) throw new Error('expected stx_signMessage result');
    expect(String(stxSignRes.result.signature).length).toBeGreaterThan(64);
  });

  it('rejects unsupported and Object.prototype method names before queuing any approval', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const router = createRpcRouter({ signer, isUnlocked: () => true });
    const leather = createLeatherProvider((method, params) =>
      router.handleRpc({ origin: TEST_ORIGIN, method, params })
    );

    for (const badMethod of [
      'eth_requestAccounts',
      'toString',
      'constructor',
      'valueOf',
      'hasOwnProperty',
    ]) {
      await expect(leather.request(badMethod)).rejects.toMatchObject({
        jsonrpc: '2.0',
        error: { code: 4200, message: expect.stringContaining('Unsupported Leather RPC method') },
      });
    }
    expect(router.listPendingApprovals()).toEqual([]);
  });
});

describe('Phantom-compatible Solana provider', () => {
  it('enforces onlyIfTrusted, signs BOM UTF-8 messages, signs real VersionedTransaction, and unsubscribes listeners', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const sol0 = await signer.getAccount('sol', 0);
    const sol1 = await signer.getAccount('sol', 1);

    let autoApprove = false;
    const router = createRpcRouter({
      signer,
      isUnlocked: () => true,
      onApprovalQueued: () => {
        if (!autoApprove) return;
        for (const pending of router.listPendingApprovals()) {
          void router.resolveApproval(pending.id, true);
        }
      },
    });

    const solana = createSolanaProvider((method, params) =>
      router.handleRpc({ origin: TEST_ORIGIN, method, params })
    );

    expect(solana.isPhantom).toBe(false);
    expect(solana.isStackr).toBe(true);
    expect(solana.isConnected).toBe(false);
    expect(solana.publicKey).toBeNull();

    // Silent connect on an untrusted origin rejects without queuing an approval.
    await expect(solana.connect({ onlyIfTrusted: true })).rejects.toThrow('not trusted');
    expect(solana.isConnected).toBe(false);
    expect(router.listPendingApprovals()).toEqual([]);

    const connectEvents: unknown[] = [];
    const disconnectEvents: number[] = [];
    const onConnect = (pk: unknown): void => {
      connectEvents.push(pk);
    };
    solana.on('connect', onConnect);
    solana.on('disconnect', () => {
      disconnectEvents.push(1);
    });

    // Interactive connect succeeds after approval, and subsequent silent connect succeeds.
    autoApprove = true;
    const connected = await solana.connect();
    expect(solana.isConnected).toBe(true);
    expect(solana.publicKey?.toBase58()).toBe(sol0.address);
    expect(connected.publicKey.toString()).toBe(sol0.address);
    expect(connected.publicKey.toJSON()).toBe(sol0.address);
    expect(connected.publicKey.toBytes()).toHaveLength(32);
    expect(connected.publicKey.equals(sol0.address)).toBe(true);
    expect(connected.publicKey.equals(connected.publicKey)).toBe(true);
    expect(connected.publicKey.equals(null)).toBe(false);
    expect(connectEvents).toHaveLength(1);

    // Silent reconnect now succeeds without creating a new approval prompt.
    autoApprove = false;
    const silentReconnect = await solana.connect({ onlyIfTrusted: true });
    expect(silentReconnect.publicKey.toBase58()).toBe(sol0.address);
    expect(router.listPendingApprovals()).toEqual([]);
    expect(connectEvents).toHaveLength(2);

    // Sign UTF-8 message and a leading UTF-8 BOM message, verifying signatures against exact input bytes.
    autoApprove = true;
    const sol0PubBytes = decodeBase58(sol0.address);
    const plainBytes = new TextEncoder().encode('Stackr Solana Auth');
    const signedPlain = await solana.signMessage(plainBytes);
    expect(signedPlain.signature).toBeInstanceOf(Uint8Array);
    expect(signedPlain.signature).toHaveLength(64);
    expect(ed25519.verify(signedPlain.signature, plainBytes, sol0PubBytes)).toBe(true);

    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x78]);
    const signedBom = await solana.signMessage(bomBytes);
    expect(ed25519.verify(signedBom.signature, bomBytes, sol0PubBytes)).toBe(true);
    expect(ed25519.verify(signedBom.signature, new Uint8Array([0x78]), sol0PubBytes)).toBe(false);

    // Reject invalid UTF-8 bytes before contacting background.
    autoApprove = false;
    await expect(solana.signMessage(new Uint8Array([0xff, 0xfe, 0xfd]))).rejects.toThrow(
      'readable UTF-8'
    );
    expect(router.listPendingApprovals()).toEqual([]);

    // Sign a real @solana/web3.js VersionedTransaction and verify its required signer slot.
    autoApprove = true;
    const payerKey = new PublicKey(sol0.address);
    const recipientKey = new PublicKey(sol1.address);
    const v0Message = new TransactionMessage({
      payerKey,
      recentBlockhash: SAMPLE_BLOCKHASH,
      instructions: [
        SystemProgram.transfer({
          fromPubkey: payerKey,
          toPubkey: recipientKey,
          lamports: 250_000_000,
        }),
      ],
    }).compileToV0Message();
    const versionedTx = new VersionedTransaction(v0Message);
    const signedVersioned = await solana.signTransaction(versionedTx);
    expect(signedVersioned).toBe(versionedTx);
    const versionedSig = versionedTx.signatures[0];
    if (versionedSig === undefined) throw new Error('expected signature in VersionedTransaction');
    expect(versionedSig).toHaveLength(64);
    expect(ed25519.verify(versionedSig, versionedTx.message.serialize(), sol0PubBytes)).toBe(true);

    // Sign a real @solana/web3.js legacy Transaction and verify its attached signature.
    const legacyTx = new Transaction({
      feePayer: payerKey,
      recentBlockhash: SAMPLE_BLOCKHASH,
    }).add(
      SystemProgram.transfer({
        fromPubkey: payerKey,
        toPubkey: recipientKey,
        lamports: 100_000,
      })
    );
    const signedLegacy = await solana.signTransaction(legacyTx);
    expect(signedLegacy).toBe(legacyTx);
    const legacySig = legacyTx.signatures[0]?.signature;
    if (legacySig === null || legacySig === undefined) {
      throw new Error('expected signature on legacy Transaction');
    }
    expect(ed25519.verify(legacySig, legacyTx.serializeMessage(), sol0PubBytes)).toBe(true);

    // Sign raw serialized transaction message bytes.
    const rawSigned = await solana.signTransaction(v0Message.serialize());
    if (!('signature' in rawSigned)) throw new Error('expected detached signature result');
    expect(rawSigned.signature).toHaveLength(64);
    expect(decodeBase58(rawSigned.signatureBase58)).toEqual(rawSigned.signature);
    expect(ed25519.verify(rawSigned.signature, v0Message.serialize(), sol0PubBytes)).toBe(true);

    // Unsubscribe onConnect, disconnect, then reconnect and verify removed listener receives no event.
    solana.off('connect', onConnect);
    await solana.disconnect();
    expect(solana.isConnected).toBe(false);
    expect(solana.publicKey).toBeNull();
    expect(disconnectEvents).toHaveLength(1);

    await solana.connect();
    expect(solana.isConnected).toBe(true);
    expect(connectEvents).toHaveLength(2);
  });

  it('invalidates a pending connect when disconnect runs while allowing a later connect to complete', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const sol0 = await signer.getAccount('sol', 0);
    const router = createRpcRouter({ signer, isUnlocked: () => true });

    const solana = createSolanaProvider((method, params) =>
      router.handleRpc({ origin: TEST_ORIGIN, method, params })
    );

    const connectEvents: unknown[] = [];
    solana.on('connect', (pk) => {
      connectEvents.push(pk);
    });

    // Start interactive connect, then disconnect before the user approves.
    const staleConnect = solana.connect();
    const pending = await vi.waitUntil(() => router.listPendingApprovals()[0]);

    await solana.disconnect();
    await router.resolveApproval(pending.id, true);

    await expect(staleConnect).rejects.toThrow('cancelled by disconnect');
    expect(solana.isConnected).toBe(false);
    expect(solana.publicKey).toBeNull();
    expect(connectEvents).toHaveLength(0);

    // A fresh connect started after disconnect completes normally.
    const freshConnect = await solana.connect();
    expect(freshConnect.publicKey.toBase58()).toBe(sol0.address);
    expect(solana.isConnected).toBe(true);
    expect(solana.publicKey?.toBase58()).toBe(sol0.address);
    expect(connectEvents).toHaveLength(1);
  });

  it('emits accountChanged when a subsequent connect returns a different Solana address', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const sol0 = await signer.getAccount('sol', 0);
    const sol1 = await signer.getAccount('sol', 1);
    let active = sol0;

    const solana = createSolanaProvider(async (method) => {
      if (method === 'sol_connect') {
        return { address: active.address, publicKey: active.publicKey };
      }
      throw new Error(`Unexpected method: ${method}`);
    });

    const changed: unknown[] = [];
    solana.on('accountChanged', (pk) => {
      changed.push(pk);
    });

    await solana.connect();
    active = sol1;
    await solana.connect();
    expect(changed).toHaveLength(1);
    expect(solana.publicKey?.toBase58()).toBe(sol1.address);
  });
});

describe('non-destructive window provider installation', () => {
  it('preserves window.stackr contracts and installs unclaimed standard globals without overwriting existing wallets', () => {
    const transport = async (): Promise<unknown> => null;
    const providers = {
      ethereum: createEthereumProvider(transport),
      leather: createLeatherProvider(transport),
      btc: createStackrRpcProvider(transport),
      stacks: createStackrRpcProvider(transport),
      solana: createStackrSolanaProvider(transport),
      phantomSolana: createSolanaProvider(transport),
      sui: createSuiProvider(transport),
    };

    // Clean window: all globals are populated with distinct Stackr-native vs compatibility objects.
    const cleanWindow: WindowProviderHost = {};
    installWindowProviders(cleanWindow, providers);
    expect(cleanWindow.stackr?.ethereum).toBe(providers.ethereum);
    expect(cleanWindow.stackr?.leather).toBe(providers.leather);
    expect(cleanWindow.stackr?.btc).toBe(providers.btc);
    expect(cleanWindow.stackr?.stacks).toBe(providers.stacks);
    expect(cleanWindow.stackr?.solana).toBe(providers.solana);
    expect(cleanWindow.stackr?.sui).toBe(providers.sui);
    expect(cleanWindow.ethereum).toBe(providers.ethereum);
    expect(cleanWindow.LeatherProvider).toBe(providers.leather);
    expect(cleanWindow.btc).toBe(providers.leather);
    expect(cleanWindow.StacksProvider).toBe(providers.leather);
    expect(cleanWindow.phantom).toEqual({ solana: providers.phantomSolana });

    // Window with MetaMask, Leather, and Phantom already installed: preserve them all.
    const existingEth = { isMetaMask: true };
    const existingLeather = { isLeather: true };
    const existingPhantomSol = { isPhantom: true };
    const occupiedWindow: WindowProviderHost = {
      ethereum: existingEth,
      LeatherProvider: existingLeather,
      phantom: { solana: existingPhantomSol, ethereum: existingEth },
    };
    installWindowProviders(occupiedWindow, providers);

    expect(occupiedWindow.stackr?.ethereum).toBe(providers.ethereum);
    expect(occupiedWindow.stackr?.leather).toBe(providers.leather);
    expect(occupiedWindow.stackr?.solana).toBe(providers.solana);
    expect(occupiedWindow.ethereum).toBe(existingEth);
    expect(occupiedWindow.LeatherProvider).toBe(existingLeather);
    expect(occupiedWindow.phantom).toEqual({
      solana: existingPhantomSol,
      ethereum: existingEth,
    });

    // Window with phantom namespace present (e.g. phantom.ethereum) but no phantom.solana.
    const partialPhantomWindow: WindowProviderHost = {
      phantom: { ethereum: existingEth },
    };
    installWindowProviders(partialPhantomWindow, providers);
    expect(partialPhantomWindow.phantom).toEqual({
      ethereum: existingEth,
      solana: providers.phantomSolana,
    });
  });

  it('survives non-writable window properties without throwing', () => {
    const transport = async (): Promise<unknown> => null;
    const providers = {
      ethereum: createEthereumProvider(transport),
      leather: createLeatherProvider(transport),
      btc: createStackrRpcProvider(transport),
      stacks: createStackrRpcProvider(transport),
      solana: createStackrSolanaProvider(transport),
      phantomSolana: createSolanaProvider(transport),
      sui: createSuiProvider(transport),
    };

    const lockedWindow: WindowProviderHost = {};
    Object.defineProperty(lockedWindow, 'ethereum', {
      value: undefined,
      writable: false,
      configurable: false,
    });

    expect(() => installWindowProviders(lockedWindow, providers)).not.toThrow();
    expect(lockedWindow.stackr?.ethereum).toBe(providers.ethereum);
    expect(lockedWindow.LeatherProvider).toBe(providers.leather);
  });
});
