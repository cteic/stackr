import type { LocalAddresses } from './accounts';
import { validateMnemonic, type Signer } from './contracts/signer';
import { ensureLocalSeed, type EnsureSeedResult } from './local-seed';
import { validateRestorePhrase } from './restore-flow';

export type LocalWalletStatus = 'idle' | 'preparing' | 'ready' | 'error';

export interface LocalWalletState {
  status: LocalWalletStatus;
  /** How this device got its seed — drives the one-time backup interstitial. */
  seedResult: EnsureSeedResult | null;
  addresses: LocalAddresses;
}

export interface LocalWalletStore {
  getState(): LocalWalletState;
  subscribe(listener: () => void): () => void;
  /**
   * Silent seed bootstrap + first-account derivation for BTC/STX/ETH/SOL/SUI.
   * Idempotent and race-safe: concurrent calls share one in-flight run, a
   * completed run is never repeated, and a failed run may be retried.
   */
  bootstrap(): Promise<void>;
  /**
   * Load an already-stored seed without generating a new one. Returns true if
   * a seed was present and derived, or false if the device has no wallet yet.
   */
  hydrate(): Promise<boolean>;
  /**
   * Replace the local recovery phrase with a user-supplied BIP-39 mnemonic and
   * re-derive accounts. Validates before wiping so an invalid phrase can never
   * erase the existing wallet.
   */
  restore(mnemonic: string): Promise<void>;
  /**
   * Wipe the stored BIP-39 phrase from hardware-backed storage and reset state.
   */
  wipe(): Promise<void>;
}

const EMPTY_ADDRESSES: LocalAddresses = {
  btc: null,
  stx: null,
  sui: null,
  eth: null,
  sol: null,
};

export type KeysChangeReason = 'restore' | 'wipe';

export function createLocalWalletStore(deps: {
  signer: Signer;
  generate: () => string;
  validate?: (phrase: string) => boolean;
  /**
   * Runs before a restore or wipe touches the keys, and only after the new
   * phrase is valid. Anything tied to the old keys (queued link sign
   * requests, the link session, per-wallet choices) is dropped here, so
   * nothing queued under one key can be signed with another.
   */
  onKeysChanging?: (reason: KeysChangeReason) => Promise<void>;
}): LocalWalletStore {
  const validate = deps.validate ?? validateMnemonic;
  let state: LocalWalletState = { status: 'idle', seedResult: null, addresses: EMPTY_ADDRESSES };
  let inFlight: Promise<void> | null = null;
  let inFlightBootstrap: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function setState(next: LocalWalletState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  async function deriveAddresses(): Promise<LocalAddresses> {
    const [btc, stx, sui, eth, sol] = await Promise.all([
      deps.signer.getAccount('btc', 0),
      deps.signer.getAccount('stx', 0),
      deps.signer.getAccount('sui', 0),
      deps.signer.getAccount('eth', 0),
      deps.signer.getAccount('sol', 0),
    ]);
    return {
      btc: btc.address,
      stx: stx.address,
      sui: sui.address,
      eth: eth.address,
      sol: sol.address,
    };
  }

  async function runBootstrap(): Promise<void> {
    setState({ ...state, status: 'preparing' });
    try {
      const seedResult = await ensureLocalSeed(deps.signer, deps.generate);
      const addresses = await deriveAddresses();
      setState({
        status: 'ready',
        seedResult,
        addresses,
      });
    } catch (error) {
      setState({ ...state, status: 'error' });
      throw error;
    }
  }

  async function runRestore(phrase: string): Promise<void> {
    // Drop the old addresses first: none may stay on screen once its key could be gone.
    setState({ status: 'preparing', seedResult: null, addresses: EMPTY_ADDRESSES });
    try {
      await deps.onKeysChanging?.('restore');
      await deps.signer.replace(phrase);
      const addresses = await deriveAddresses();
      setState({
        status: 'ready',
        seedResult: 'existing',
        addresses,
      });
    } catch (error) {
      setState({ ...state, status: 'error' });
      throw error;
    }
  }

  async function runHydrate(): Promise<boolean> {
    setState({ ...state, status: 'preparing' });
    try {
      const initialized = await deps.signer.isInitialized();
      if (!initialized) {
        setState({ status: 'idle', seedResult: null, addresses: EMPTY_ADDRESSES });
        return false;
      }
      const addresses = await deriveAddresses();
      setState({
        status: 'ready',
        seedResult: 'existing',
        addresses,
      });
      return true;
    } catch (error) {
      setState({ ...state, status: 'error' });
      throw error;
    }
  }

  async function runWipe(): Promise<void> {
    await deps.onKeysChanging?.('wipe');
    await deps.signer.wipe();
    setState({ status: 'idle', seedResult: null, addresses: EMPTY_ADDRESSES });
  }

  function trackInFlight<T>(work: () => Promise<T>): Promise<T> {
    const run = work();
    const settled = run.then(
      () => undefined,
      () => undefined
    );
    const tracked = settled.finally(() => {
      if (inFlight === tracked) inFlight = null;
    });
    inFlight = tracked;
    return run;
  }

  function currentStatus(): LocalWalletStatus {
    return state.status;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async bootstrap(): Promise<void> {
      if (currentStatus() === 'ready') return;
      if (inFlightBootstrap !== null) return inFlightBootstrap;
      while (inFlight !== null) {
        await inFlight;
      }
      if (currentStatus() === 'ready') return;
      if (inFlightBootstrap !== null) return inFlightBootstrap;
      const run = trackInFlight(runBootstrap);
      const tracked = run.finally(() => {
        if (inFlightBootstrap === tracked) inFlightBootstrap = null;
      });
      inFlightBootstrap = tracked;
      return tracked;
    },
    async hydrate(): Promise<boolean> {
      if (currentStatus() === 'ready') return true;
      while (inFlight !== null) {
        await inFlight;
      }
      if (currentStatus() === 'ready') return true;
      return trackInFlight(runHydrate);
    },
    async restore(mnemonic: string): Promise<void> {
      const checked = validateRestorePhrase(mnemonic, validate);
      if (!checked.ok) {
        throw new Error(checked.error);
      }
      while (inFlight !== null) {
        await inFlight;
      }
      return trackInFlight(() => runRestore(checked.phrase));
    },
    async wipe(): Promise<void> {
      while (inFlight !== null) {
        await inFlight;
      }
      return trackInFlight(runWipe);
    },
  };
}
