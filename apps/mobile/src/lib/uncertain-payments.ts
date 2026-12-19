import { z } from 'zod';

import type { SecureStorage } from './contracts/signer';
import type { PendingBroadcast } from './send-flow';

/**
 * Payments whose broadcast got no clear answer. While one is listed, the
 * send screen will not build and sign the same payment again; it offers to
 * send the same signed bytes instead. Kept on the device for a day so an app
 * restart does not lift the block.
 */
export const UNCERTAIN_PAYMENTS_KEY = 'stackr.uncertain_payments.v1';

/** How long a block lasts with no answer: long enough to check activity. */
export const UNCERTAIN_PAYMENT_TTL_MS = 24 * 60 * 60 * 1000;

/** Most blocks kept; the oldest goes first. Keeps the stored value small. */
export const UNCERTAIN_PAYMENTS_MAX = 5;

export interface UncertainPayment {
  key: string;
  pending: PendingBroadcast;
  feeDisplay: string;
  reason: string;
  /** When the block was recorded, in ms since the epoch. */
  recordedAt: number;
}

export interface UncertainPaymentStore {
  getState(): readonly UncertainPayment[];
  subscribe(listener: () => void): () => void;
  /** Read the saved blocks once; later calls do nothing. */
  load(): Promise<void>;
  record(payment: Omit<UncertainPayment, 'recordedAt'>): Promise<void>;
  forget(key: string): Promise<void>;
  find(key: string): UncertainPayment | undefined;
  /** Drop every block, for the wipe and restore paths. */
  clear(): Promise<void>;
}

const PendingSchema = z.union([
  z.object({ chain: z.enum(['btc', 'stx', 'eth', 'sol']), signed: z.string().min(1) }),
  z.object({
    chain: z.literal('sui'),
    signed: z.object({ txBytesBase64: z.string().min(1), signatureBase64: z.string().min(1) }),
  }),
]);

const StoredSchema = z.array(
  z.object({
    key: z.string().min(1),
    pending: PendingSchema,
    feeDisplay: z.string(),
    reason: z.string(),
    recordedAt: z.number(),
  })
);

function parseStored(raw: string | null): UncertainPayment[] {
  if (raw === null || raw.trim() === '') return [];
  try {
    const parsed = StoredSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export interface UncertainPaymentStoreDeps {
  storage?: SecureStorage;
  now?: () => number;
  ttlMs?: number;
}

export function createUncertainPaymentStore(
  deps: UncertainPaymentStoreDeps = {}
): UncertainPaymentStore {
  const now = deps.now ?? Date.now;
  const ttlMs = deps.ttlMs ?? UNCERTAIN_PAYMENT_TTL_MS;
  let state: readonly UncertainPayment[] = [];
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function live(entries: readonly UncertainPayment[]): UncertainPayment[] {
    const cutoff = now() - ttlMs;
    return entries.filter((entry) => entry.recordedAt > cutoff);
  }

  function emit(next: readonly UncertainPayment[]): void {
    state = next;
    for (const listener of listeners) listener();
  }

  async function persist(next: readonly UncertainPayment[]): Promise<void> {
    if (deps.storage === undefined) return;
    if (next.length === 0) {
      await deps.storage.delete(UNCERTAIN_PAYMENTS_KEY);
      return;
    }
    await deps.storage.set(UNCERTAIN_PAYMENTS_KEY, JSON.stringify(next));
  }

  function load(): Promise<void> {
    if (loading !== null) return loading;
    loading = (async () => {
      if (deps.storage === undefined) return;
      const stored = live(parseStored(await deps.storage.get(UNCERTAIN_PAYMENTS_KEY)));
      const merged = [
        ...stored.filter((entry) => !state.some((held) => held.key === entry.key)),
        ...state,
      ];
      emit(merged.slice(-UNCERTAIN_PAYMENTS_MAX));
    })();
    return loading;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load,
    async record(payment) {
      const entry: UncertainPayment = { ...payment, recordedAt: now() };
      const next = [...live(state).filter((held) => held.key !== payment.key), entry].slice(
        -UNCERTAIN_PAYMENTS_MAX
      );
      emit(next);
      await persist(next);
    },
    async forget(key) {
      if (!state.some((entry) => entry.key === key)) return;
      const next = state.filter((entry) => entry.key !== key);
      emit(next);
      await persist(next);
    },
    find: (key) => live(state).find((entry) => entry.key === key),
    async clear() {
      emit([]);
      if (deps.storage !== undefined) await deps.storage.delete(UNCERTAIN_PAYMENTS_KEY);
    },
  };
}
