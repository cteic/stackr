import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import { WalletReadyState } from '@solana/wallet-adapter-base';
import { WalletConnectModal } from '@/components/wallet-connect-modal';
import { walletModalOpenAtom } from '@/lib/wallet-modal-store';
import {
  browserWalletAddressesAtom,
  clearConnectedAddressesAtom,
  connectedAddressesAtom,
} from '@/lib/wallet-store';

import { useWalletConnections, type WalletConnection } from './use-wallet-connections';

const store = getDefaultStore();
const noOp = () => undefined;

// These suites exercise app wiring without opening an extension, making
// network requests or using a real wallet. The modal is real.
vi.mock('wagmi', () => ({
  useConnect: () => ({ connectors: [], connectAsync: vi.fn() }),
  useDisconnect: () => ({ disconnect: vi.fn() }),
}));
interface SolanaWalletFixture {
  select: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn<() => Promise<void>>>;
  disconnect: ReturnType<typeof vi.fn>;
  wallet: { adapter: { name: string; connected: boolean } } | null;
  wallets: { adapter: { name: string }; readyState: WalletReadyState }[];
  connected: boolean;
  connecting: boolean;
  disconnecting: boolean;
}

const solana = vi.hoisted(
  (): SolanaWalletFixture => ({
    select: vi.fn(),
    connect: vi.fn<() => Promise<void>>(),
    disconnect: vi.fn(),
    wallet: null,
    wallets: [],
    connected: false,
    connecting: false,
    disconnecting: false,
  }),
);
vi.mock('@solana/wallet-adapter-react', () => ({
  useWallet: () => solana,
}));
vi.mock('@/lib/stackr-link', () => ({
  useStackrLinkConnection: () => ({ available: false, connected: false }),
}));
vi.mock('@/lib/stacks-connect', () => ({
  connectStacksWallet: vi.fn(async () => null),
  disconnectStacksWallet: vi.fn(),
  isStacksWalletConnected: () => false,
  readStacksAddresses: () => null,
}));

const mocks = vi.hoisted(() => {
  const address = `0x${'a'.repeat(64)}`;
  return {
    address,
    connectSuiWallet: vi.fn<() => Promise<string[] | null>>(),
    disconnectSuiWallet: vi.fn(),
    isSuiWalletAvailable: vi.fn<() => boolean>(),
    isSuiWalletRemembered: vi.fn<() => boolean>(),
    restoreSuiWallet: vi.fn<() => Promise<string[] | null>>(),
    subscribeSuiWalletAvailability: vi.fn<() => () => void>(),
  };
});
vi.mock('@/lib/sui-connect', () => ({
  connectSuiWallet: mocks.connectSuiWallet,
  disconnectSuiWallet: mocks.disconnectSuiWallet,
  isSuiWalletAvailable: mocks.isSuiWalletAvailable,
  isSuiWalletRemembered: mocks.isSuiWalletRemembered,
  restoreSuiWallet: mocks.restoreSuiWallet,
  subscribeSuiWalletAvailability: mocks.subscribeSuiWalletAvailability,
}));

function slushEntry(connections: WalletConnection[]): WalletConnection {
  const entry = connections.find(connection => connection.id === 'slush');
  if (!entry) throw new Error('expected a slush entry in the wallet registry');
  return entry;
}

describe('useWalletConnections — Slush (sui)', () => {
  beforeEach(() => {
    mocks.connectSuiWallet.mockResolvedValue([mocks.address]);
    mocks.isSuiWalletAvailable.mockReturnValue(true);
    mocks.isSuiWalletRemembered.mockReturnValue(false);
    mocks.restoreSuiWallet.mockResolvedValue(null);
    mocks.subscribeSuiWalletAvailability.mockReturnValue(() => undefined);
  });

  afterEach(() => {
    cleanup();
    store.set(clearConnectedAddressesAtom, 'sui');
    vi.clearAllMocks();
  });

  it('exposes a Slush entry contributing the sui chain', () => {
    const { result } = renderHook(() => useWalletConnections(noOp));

    const entry = slushEntry(result.current);
    expect(entry.name).toBe('Slush');
    expect(entry.chains).toEqual(['sui']);
    expect(entry.installed).toBe(true);
    expect(entry.connected).toBe(false);
  });

  it('connect() writes the discovered address into the wallet store', async () => {
    const { result } = renderHook(() => useWalletConnections(noOp));

    await act(async () => {
      await slushEntry(result.current).connect();
    });

    expect(store.get(connectedAddressesAtom).sui).toEqual([mocks.address]);
    expect(slushEntry(result.current).connected).toBe(true);
  });

  it('leaves the store untouched when the user cancels the connect', async () => {
    mocks.connectSuiWallet.mockResolvedValue(null);
    const { result } = renderHook(() => useWalletConnections(noOp));

    await act(async () => {
      await slushEntry(result.current).connect();
    });

    expect(store.get(connectedAddressesAtom).sui).toBeUndefined();
  });

  it('disconnect() clears the sui addresses and forgets the wallet session', async () => {
    const { result } = renderHook(() => useWalletConnections(noOp));
    await act(async () => {
      await slushEntry(result.current).connect();
    });

    await act(async () => {
      await slushEntry(result.current).disconnect();
    });

    expect(store.get(connectedAddressesAtom).sui).toBeUndefined();
    expect(mocks.disconnectSuiWallet).toHaveBeenCalledOnce();
    expect(slushEntry(result.current).connected).toBe(false);
  });

  it('restores a remembered session on mount once the wallet is available', async () => {
    mocks.isSuiWalletRemembered.mockReturnValue(true);
    mocks.restoreSuiWallet.mockResolvedValue([mocks.address]);

    const { result } = renderHook(() => useWalletConnections(noOp));

    await waitFor(() => expect(store.get(connectedAddressesAtom).sui).toEqual([mocks.address]));
    expect(slushEntry(result.current).connected).toBe(true);
  });
});

function getDialogButton(name: string): HTMLButtonElement {
  const button = screen.getByRole('button', { name });
  if (!(button instanceof HTMLButtonElement)) throw new Error(`expected native button: ${name}`);
  return button;
}

describe('Wallet connect dialog: Phantom', () => {
  const onManualSolanaConnect = vi.fn();
  const element = () => <WalletConnectModal onManualSolanaConnect={onManualSolanaConnect} />;
  const phantom = { adapter: { name: 'Phantom', connected: false } };

  beforeEach(() => {
    solana.select.mockReset();
    solana.connect.mockReset().mockResolvedValue(undefined);
    solana.wallet = null;
    solana.wallets = [];
    solana.connected = false;
    solana.connecting = false;
    solana.disconnecting = false;
    mocks.isSuiWalletAvailable.mockReturnValue(false);
    mocks.isSuiWalletRemembered.mockReturnValue(false);
    mocks.subscribeSuiWalletAvailability.mockReturnValue(noOp);
    vi.stubGlobal('phantom', {});
    store.set(walletModalOpenAtom, true);
    onManualSolanaConnect.mockClear();
  });

  afterEach(() => {
    cleanup();
    store.set(walletModalOpenAtom, false);
    store.set(browserWalletAddressesAtom, {});
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('surfaces a rejection from an already selected wallet and supports retry', async () => {
    solana.wallet = phantom;
    solana.connect.mockRejectedValueOnce(new Error('User rejected'));

    const { rerender } = render(element());
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    const error = await screen.findByRole('alert');
    expect(error.textContent).toContain('Connection failed or was cancelled.');
    expect(
      screen.getByRole('link', { name: 'add a watch-only address' }).getAttribute('href'),
    ).toBe('/wallet/add');
    expect(solana.select).not.toHaveBeenCalled();

    solana.connect.mockImplementationOnce(async () => {
      solana.wallet = { adapter: { name: 'Phantom', connected: true } };
      solana.connected = true;
      store.set(browserWalletAddressesAtom, { sol: ['11111111111111111111111111111111'] });
      rerender(element());
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('closes the dialog when the user chooses the watch-only fallback', async () => {
    solana.wallet = phantom;
    solana.connect.mockRejectedValueOnce(new Error('User rejected'));

    render(element());
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    const fallback = await screen.findByRole('link', { name: 'add a watch-only address' });
    // The test checks the dialog transition, not Next.js route navigation.
    fallback.addEventListener('click', event => event.preventDefault());
    fireEvent.click(fallback);

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps waiting through selection and shows an error when the new wallet rejects', async () => {
    solana.connect.mockRejectedValueOnce(new Error('User cancelled'));
    const { rerender } = render(element());

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(onManualSolanaConnect).toHaveBeenCalledOnce();
    expect(solana.select).toHaveBeenCalledWith('Phantom');
    expect(solana.connect).not.toHaveBeenCalled();
    expect(getDialogButton('Connecting…').disabled).toBe(true);

    solana.wallet = phantom;
    rerender(element());
    await screen.findByRole('alert');
    expect(solana.connect).toHaveBeenCalledOnce();
    expect(getDialogButton('Connect').disabled).toBe(false);
  });

  it('offers Connect for a registered Phantom without a legacy window global', () => {
    vi.unstubAllGlobals();
    solana.wallets = [{ ...phantom, readyState: WalletReadyState.Installed }];

    render(element());

    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
    expect(
      screen
        .getAllByRole('link', { name: 'Install' })
        .some(link => link.getAttribute('href') === 'https://phantom.app/download'),
    ).toBe(false);
  });

  it.each([true, false])(
    'waits for Phantom approval past the selection timeout (already selected: %s)',
    async alreadySelected => {
      vi.useFakeTimers();
      if (alreadySelected) {
        solana.wallet = phantom;
        solana.connecting = true;
      }
      const { rerender } = render(element());
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
      if (!alreadySelected) {
        expect(solana.select).toHaveBeenCalledWith('Phantom');
        solana.wallet = phantom;
        solana.connecting = true;
        rerender(element());
      }

      await act(async () => vi.advanceTimersByTimeAsync(5001));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(getDialogButton('Connecting…').disabled).toBe(true);

      await act(async () => {
        solana.wallet = { adapter: { name: 'Phantom', connected: true } };
        solana.connected = true;
        solana.connecting = false;
        store.set(browserWalletAddressesAtom, { sol: ['11111111111111111111111111111111'] });
        rerender(element());
      });

      expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(solana.connect).not.toHaveBeenCalled();
    },
  );

  it('releases pending state when the selected adapter is removed', async () => {
    solana.wallet = phantom;
    solana.connecting = true;
    const { rerender } = render(element());
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));

    solana.wallet = null;
    solana.connecting = false;
    rerender(element());

    expect((await screen.findByRole('alert')).textContent).toContain('Connection failed');
    expect(getDialogButton('Connect').disabled).toBe(false);
    expect(solana.connect).not.toHaveBeenCalled();
  });

  it('releases pending state when the provider never selects the requested adapter', async () => {
    vi.useFakeTimers();
    render(element());
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await act(async () => vi.advanceTimersByTimeAsync(5000));

    expect(screen.getByRole('alert').textContent).toContain('Connection failed');
    expect(solana.connect).not.toHaveBeenCalled();
    expect(getDialogButton('Connect').disabled).toBe(false);
  });
});
