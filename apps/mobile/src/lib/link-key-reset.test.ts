import {
  InMemoryLinkHub,
  WalletLinkSession,
  WebLinkSession,
  type AnnouncedAddress,
  type SignResult,
} from '@stackr/wallet-link';
import { describe, expect, it, vi } from 'vitest';

import { createSigner, generateMnemonic, type SecureStorage } from './contracts/signer';
import { createLinkKeyReset } from './link-key-reset';
import { createLinkSessionStore } from './link-session-store';
import { createLinkSignBridge } from './link-sign-bridge';
import { createLocalWalletStore } from './local-wallet-store';
import { createSignRequestQueue } from './sign-requests';

const ADDRESSES: AnnouncedAddress[] = [
  { chain: 'stx', address: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7', label: 'Stacks' },
];

const RESTORE_PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

function memoryStorage(): SecureStorage {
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

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function pairedHarness() {
  const hub = new InMemoryLinkHub();
  const web = WebLinkSession.create(hub.connect());
  const executor = vi.fn((): Promise<SignResult> =>
    Promise.resolve({ status: 'approved', signature: 'sig' })
  );
  const bridge = createLinkSignBridge(executor);
  const queue = createSignRequestQueue(bridge.transport);
  const session = createLinkSessionStore({
    createTransport: () => hub.connect(),
    join: (transport, qr) => WalletLinkSession.join(transport, qr),
    bridge,
  });
  await session.getState().pair(web.qrPayload(), ADDRESSES);
  await flush();

  const signer = createSigner(memoryStorage());
  const wallet = createLocalWalletStore({
    signer,
    generate: generateMnemonic,
    onKeysChanging: createLinkKeyReset({
      clearQueue: () => queue.getState().clear(),
      disconnect: () => session.getState().disconnect(),
    }),
  });
  await wallet.bootstrap();

  return { web, executor, queue, session, wallet };
}

describe('link reset when the keys change', () => {
  it('never signs a request queued before a restore with the restored key', async () => {
    const { web, executor, queue, session, wallet } = await pairedHarness();

    const verdict = web.requestSignature({ chain: 'stx', kind: 'message', payload: 'Sign in' });
    await flush();
    const queued = queue.getState().queue[0];
    expect(queued).toBeDefined();

    await wallet.restore(RESTORE_PHRASE);

    expect(queue.getState().queue).toEqual([]);
    expect(session.getState().link).toEqual({ status: 'idle' });
    await expect(verdict).rejects.toThrow('wallet disconnected');

    // A tap that was already on its way still has nothing to sign.
    await queue.getState().resolve({ id: queued?.id ?? '', approved: true });
    expect(executor).not.toHaveBeenCalled();
  });

  it('drops the link and the queue on wipe too', async () => {
    const { web, queue, session, wallet } = await pairedHarness();
    const verdict = web.requestSignature({ chain: 'stx', kind: 'message', payload: 'Sign in' });
    await flush();

    await wallet.wipe();
    await expect(verdict).rejects.toThrow('wallet disconnected');

    expect(queue.getState().queue).toEqual([]);
    expect(session.getState().link).toEqual({ status: 'idle' });
  });

  it('leaves the link alone when the restore phrase is invalid', async () => {
    const { web, queue, session, wallet } = await pairedHarness();
    const verdict = web.requestSignature({ chain: 'stx', kind: 'message', payload: 'Sign in' });
    verdict.catch(() => undefined);
    await flush();

    await expect(wallet.restore('not a phrase')).rejects.toThrow();

    expect(queue.getState().queue).toHaveLength(1);
    expect(session.getState().link.status).toBe('paired');
  });
});
