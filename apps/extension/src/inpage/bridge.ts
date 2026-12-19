import type { SignerChain } from '@stackr/signer';

import { INPAGE_SOURCE, parseContentReply, parseContentWalletEvent } from '../bridge-messages.js';
import { isRpcErrorCode, ProviderRpcError, RPC_ERROR_CODES } from '../rpc-errors.js';

/** Long enough for a person to read and answer a prompt; short enough not to leak forever. */
export const INPAGE_REQUEST_TIMEOUT_MS = 10 * 60_000;

export type GrantsRemovedListener = (chains: SignerChain[]) => void;

export interface GrantEvents {
  onGrantsRemoved(listener: GrantsRemovedListener): void;
  /** The wallet locked: accounts stay hidden until the user unlocks. */
  onLocked(listener: () => void): void;
}

export interface InpageBridge extends GrantEvents {
  call(method: string, params?: unknown): Promise<unknown>;
  /** Feed every `message` event from the window here. */
  handleMessage(data: unknown): void;
  /** Requests still waiting for an answer. */
  inflightCount(): number;
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * The page side of the content-script bridge. Every request gets a timeout,
 * a failed post is cleaned up at once, and errors keep their provider code.
 */
export function createInpageBridge(options: {
  post: (message: unknown) => void;
  timeoutMs?: number;
  makeId?: () => string;
}): InpageBridge {
  const timeoutMs = options.timeoutMs ?? INPAGE_REQUEST_TIMEOUT_MS;
  const inflight = new Map<string, PendingCall>();
  const grantListeners = new Set<GrantsRemovedListener>();
  const lockListeners = new Set<() => void>();
  let nextId = 0;
  const makeId =
    options.makeId ??
    (() => {
      nextId += 1;
      return `stackr-${Date.now()}-${nextId}`;
    });

  function settle(id: string): PendingCall | undefined {
    const pending = inflight.get(id);
    if (pending === undefined) return undefined;
    inflight.delete(id);
    clearTimeout(pending.timer);
    return pending;
  }

  return {
    call(method, params) {
      const id = makeId();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (settle(id) === undefined) return;
          reject(
            new ProviderRpcError(
              RPC_ERROR_CODES.internal,
              'Stackr Wallet did not answer in time. Try the request again.'
            )
          );
        }, timeoutMs);
        inflight.set(id, { resolve, reject, timer });
        try {
          options.post({ source: INPAGE_SOURCE, id, method, params });
        } catch {
          settle(id);
          reject(
            new ProviderRpcError(
              RPC_ERROR_CODES.invalidParams,
              'Request parameters could not be sent to Stackr Wallet'
            )
          );
        }
      });
    },

    handleMessage(data) {
      const walletEvent = parseContentWalletEvent(data);
      if (walletEvent !== null) {
        const notify =
          walletEvent.event === 'locked'
            ? [...lockListeners].map((listener) => () => listener())
            : [...grantListeners].map((listener) => () => listener(walletEvent.chains));
        for (const run of notify) {
          try {
            run();
          } catch {
            // One provider failing must not stop the others hearing it.
          }
        }
        return;
      }
      const reply = parseContentReply(data);
      if (reply === null) return;
      const pending = settle(reply.id);
      if (pending === undefined) return;
      if (reply.ok) {
        pending.resolve(reply.result);
        return;
      }
      const code = isRpcErrorCode(reply.code) ? reply.code : RPC_ERROR_CODES.internal;
      pending.reject(new ProviderRpcError(code, reply.error ?? 'Stackr Wallet request failed'));
    },

    onGrantsRemoved(listener) {
      grantListeners.add(listener);
    },

    onLocked(listener) {
      lockListeners.add(listener);
    },

    inflightCount: () => inflight.size,
  };
}
