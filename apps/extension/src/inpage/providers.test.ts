import { createSigner, type SecureStorage } from '@stackr/signer';
import { describe, expect, it } from 'vitest';

import {
  announceEip6963Provider,
  createEthereumProvider,
  createLeatherProvider,
  createSolanaProvider,
  createSuiProvider,
  decodeBase58,
  installWindowProviders,
  STACKR_ICON_DATA_URI,
  STACKR_RDNS,
  STACKR_WALLET_NAME,
  type Eip6963ProviderDetail,
  type SolanaPublicKey,
  type SolanaTransactionLike,
  type WindowProviderHost,
} from './providers.js';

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

function isCustomEventWithDetail(event: Event): event is CustomEvent<Eip6963ProviderDetail> {
  return 'detail' in event;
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

  it('emits accountsChanged once per distinct account list and isolates failing listeners', async () => {
    let currentAccounts = ['0x0000000000000000000000000000000000000001'];
    const provider = createEthereumProvider(async (method) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
        return currentAccounts;
      }
      return '0x1';
    });

    const seen: unknown[] = [];
    const listener = (accounts: unknown): void => {
      seen.push(accounts);
    };
    provider.on('accountsChanged', () => {
      throw new Error('dApp listener exploded');
    });
    provider.on('accountsChanged', listener);

    await provider.request({ method: 'eth_requestAccounts' });
    await provider.request({ method: 'eth_accounts' });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual(['0x0000000000000000000000000000000000000001']);

    currentAccounts = ['0x0000000000000000000000000000000000000002'];
    await provider.request({ method: 'eth_accounts' });
    expect(seen).toHaveLength(2);

    provider.removeListener('accountsChanged', listener);
    currentAccounts = [];
    await provider.request({ method: 'eth_accounts' });
    expect(seen).toHaveLength(2);
  });
});

describe('Leather-compatible BTC + STX provider', () => {
  it('wraps Leather and @stacks/connect methods in a JSON-RPC 2.0 envelope', async () => {
    const calls: Array<{ method: string; params: unknown }> = [];
    const leather = createLeatherProvider(
      async (method, params) => {
        calls.push({ method, params });
        if (method === 'leather_getAddresses') {
          return {
            addresses: [
              { symbol: 'BTC', type: 'p2tr', address: 'bc1ptest' },
              { symbol: 'STX', address: 'SPtest' },
            ],
          };
        }
        return { ok: true, method };
      },
      () => 'rpc-id-1'
    );

    const addrRes = await leather.request('getAddresses');
    expect(addrRes).toEqual({
      jsonrpc: '2.0',
      id: 'rpc-id-1',
      result: {
        addresses: [
          { symbol: 'BTC', type: 'p2tr', address: 'bc1ptest' },
          { symbol: 'STX', address: 'SPtest' },
        ],
      },
    });

    const signMsgRes = await leather.request('signMessage', { message: 'hello' });
    expect(signMsgRes.jsonrpc).toBe('2.0');
    expect(signMsgRes.result).toEqual({ ok: true, method: 'leather_signMessage' });

    const signPsbtRes = await leather.request({ method: 'signPsbt', params: { hex: '70736274' } });
    expect(signPsbtRes.jsonrpc).toBe('2.0');
    expect(signPsbtRes.result).toEqual({ ok: true, method: 'leather_signPsbt' });

    const stxAddrRes = await leather.request('stx_getAddresses');
    expect(stxAddrRes.result).toEqual({ ok: true, method: 'stx_getAddresses' });

    const stxSignRes = await leather.request('stx_signMessage', { message: 'sip-018' });
    expect(stxSignRes.result).toEqual({ ok: true, method: 'stx_signMessage' });

    expect(calls.map((c) => c.method)).toEqual([
      'leather_getAddresses',
      'leather_signMessage',
      'leather_signPsbt',
      'stx_getAddresses',
      'stx_signMessage',
    ]);
  });

  it('rejects unsupported Leather methods without calling transport', async () => {
    let called = false;
    const leather = createLeatherProvider(async () => {
      called = true;
      return null;
    });

    await expect(leather.request('eth_requestAccounts')).rejects.toThrow(
      'Unsupported Leather RPC method'
    );
    expect(called).toBe(false);
  });
});

describe('Phantom-compatible Solana provider', () => {
  it('supports connect, disconnect, accountChanged events, signMessage, and signTransaction', async () => {
    const signer = createSigner(createMemoryStorage());
    await signer.initialize(TEST_MNEMONIC);
    const sol0 = await signer.getAccount('sol', 0);
    const sol1 = await signer.getAccount('sol', 1);

    let activeAccount = sol0;
    const seenMethods: Array<{ method: string; params: unknown }> = [];

    const solana = createSolanaProvider(async (method, params) => {
      seenMethods.push({ method, params });
      if (method === 'sol_connect') {
        return { address: activeAccount.address, publicKey: activeAccount.publicKey };
      }
      if (method === 'sol_signMessage') {
        const msg =
          typeof params === 'object' && params !== null && 'message' in params
            ? String(params.message)
            : '';
        const signed = await signer.signMessage('sol', 0, msg);
        return {
          signature: signed.signature,
          publicKey: signed.publicKey,
          address: activeAccount.address,
        };
      }
      if (method === 'sol_signTransaction') {
        const messageBase64 =
          typeof params === 'object' && params !== null && 'messageBase64' in params
            ? String(params.messageBase64)
            : '';
        const signed = await signer.signTransaction('sol', 0, { messageBase64 });
        if (signed.kind !== 'signature') throw new Error('expected signature result');
        return {
          ...signed,
          address: activeAccount.address,
        };
      }
      throw new Error(`Unexpected method: ${method}`);
    });

    expect(solana.isPhantom).toBe(false);
    expect(solana.isStackr).toBe(true);
    expect(solana.isConnected).toBe(false);
    expect(solana.publicKey).toBeNull();

    const connectEvents: unknown[] = [];
    const disconnectEvents: number[] = [];
    const accountChangedEvents: unknown[] = [];

    const onConnect = (pk: unknown): void => {
      connectEvents.push(pk);
    };
    solana.on('connect', onConnect);
    solana.on('disconnect', () => {
      disconnectEvents.push(1);
    });
    solana.on('accountChanged', (pk: unknown) => {
      accountChangedEvents.push(pk);
    });

    const connected = await solana.connect({ onlyIfTrusted: true });
    expect(solana.isConnected).toBe(true);
    expect(solana.publicKey?.toBase58()).toBe(sol0.address);
    expect(connected.publicKey.toString()).toBe(sol0.address);
    expect(connected.publicKey.toJSON()).toBe(sol0.address);
    expect(connected.publicKey.toBytes()).toHaveLength(32);
    expect(connected.publicKey.equals(sol0.address)).toBe(true);
    expect(connected.publicKey.equals(connected.publicKey)).toBe(true);
    expect(connected.publicKey.equals(null)).toBe(false);
    expect(connectEvents).toHaveLength(1);
    expect(seenMethods[0]).toEqual({ method: 'sol_connect', params: { onlyIfTrusted: true } });

    // Sign UTF-8 Uint8Array message and verify real 64-byte ed25519 signature bytes.
    const msgBytes = new TextEncoder().encode('Stackr Solana Auth');
    const signedMsg = await solana.signMessage(msgBytes);
    expect(signedMsg.signature).toBeInstanceOf(Uint8Array);
    expect(signedMsg.signature).toHaveLength(64);
    expect(signedMsg.publicKey.toBase58()).toBe(sol0.address);

    // Reject non-UTF8 bytes before contacting background.
    await expect(solana.signMessage(new Uint8Array([0xff, 0xfe, 0xfd]))).rejects.toThrow(
      'readable UTF-8'
    );

    // Sign raw serialized transaction bytes.
    const rawTx = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const signedRaw = await solana.signTransaction(rawTx);
    if (!('signature' in signedRaw)) throw new Error('expected signature response');
    expect(signedRaw.signature).toHaveLength(64);
    expect(decodeBase58(signedRaw.signatureBase58)).toEqual(signedRaw.signature);

    // Sign Transaction-like object supporting serializeMessage + addSignature.
    let attachedKey: SolanaPublicKey | null = null;
    let attachedSig: Uint8Array | null = null;
    const txObject: SolanaTransactionLike = {
      serializeMessage: () => new Uint8Array([9, 8, 7, 6]),
      addSignature: (pk, sig) => {
        attachedKey = pk;
        attachedSig = sig;
      },
    };
    const returnedTx = await solana.signTransaction(txObject);
    expect(returnedTx).toBe(txObject);
    expect(attachedKey).not.toBeNull();
    expect(attachedSig).toHaveLength(64);

    // Account switch emits accountChanged.
    activeAccount = sol1;
    await solana.connect();
    expect(accountChangedEvents).toHaveLength(1);
    expect(solana.publicKey?.toBase58()).toBe(sol1.address);

    // Unsubscribe and disconnect.
    solana.off('connect', onConnect);
    await solana.disconnect();
    expect(solana.isConnected).toBe(false);
    expect(solana.publicKey).toBeNull();
    expect(disconnectEvents).toHaveLength(1);
    expect(connectEvents).toHaveLength(2);
  });
});

describe('non-destructive window provider installation', () => {
  it('installs window.stackr and unclaimed standard globals without overwriting existing wallets', () => {
    const transport = async (): Promise<unknown> => null;
    const providers = {
      ethereum: createEthereumProvider(transport),
      leather: createLeatherProvider(transport),
      solana: createSolanaProvider(transport),
      sui: createSuiProvider(transport),
    };

    // Clean window: all globals are populated.
    const cleanWindow: WindowProviderHost = {};
    installWindowProviders(cleanWindow, providers);
    expect(cleanWindow.stackr?.ethereum).toBe(providers.ethereum);
    expect(cleanWindow.stackr?.leather).toBe(providers.leather);
    expect(cleanWindow.stackr?.solana).toBe(providers.solana);
    expect(cleanWindow.ethereum).toBe(providers.ethereum);
    expect(cleanWindow.LeatherProvider).toBe(providers.leather);
    expect(cleanWindow.phantom).toEqual({ solana: providers.solana });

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
      solana: providers.solana,
    });
  });

  it('survives non-writable window properties without throwing', () => {
    const transport = async (): Promise<unknown> => null;
    const providers = {
      ethereum: createEthereumProvider(transport),
      leather: createLeatherProvider(transport),
      solana: createSolanaProvider(transport),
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
