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

export function createLocalWalletStore(deps: {
  signer: Signer;
  generate: () => string;
  validate?: (phrase: string) => boolean;
}): LocalWalletStore {
  const validate = deps.validate ?? validateMnemonic;
  let state: LocalWalletState = { status: 'idle', seedResult: null, addresses: EMPTY_ADDRESSES };
  let inFlight: Promise<void> | null = null;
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

  return {
    getState: () => state,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    bootstrap(): Promise<void> {
      if (state.status === 'ready') return Promise.resolve();
      if (inFlight === null) {
        const run = runBootstrap();
        const tracked = run.finally(() => {
          if (inFlight === tracked) inFlight = null;
        });
        inFlight = tracked;
      }
      return inFlight;
    },
    async restore(mnemonic: string): Promise<void> {
      const checked = validateRestorePhrase(mnemonic, validate);
      if (!checked.ok) {
        throw new Error(checked.error);
      }
      while (inFlight !== null) {
        await inFlight.catch(() => {});
      }
      const run = runRestore(checked.phrase);
      const tracked = run.finally(() => {
        if (inFlight === tracked) inFlight = null;
      });
      inFlight = tracked;
      return tracked;
    },
    async wipe(): Promise<void> {
      while (inFlight !== null) {
        await inFlight.catch(() => {});
      }
      await deps.signer.wipe();
      setState({ status: 'idle', seedResult: null, addresses: EMPTY_ADDRESSES });
    },
  };
}
