import { loadGoWasm, type GoWasmModule, type LoadGoWasmOptions } from './loader';

/**
 * How long the last `release()` waits before it closes the value. An `acquire()` in that
 * window cancels the close and reuses the value. Zero still waits for the next task, which
 * covers a UI framework that unmounts and mounts again in one pass, as some do in
 * development.
 */
const DEFAULT_CLOSE_DELAY_MS = 0;

export interface SharedResourceOptions<T> {
  /** Opens the value. Called once until the value is closed, or again after it fails. */
  open: () => Promise<T>;
  /** Closes the value after the last holder releases it. Errors are swallowed. */
  close: (value: T) => Promise<void>;
  /** Wait after the last release before closing. Default: 0 ms, the next task. */
  closeDelayMs?: number;
}

/**
 * A value opened once and shared by every holder. Call `release()` once for each
 * `acquire()`, including one that rejected.
 */
export interface SharedResource<T> {
  /** Opens the value on first use, or returns the open one. */
  acquire: () => Promise<T>;
  /** Gives up one hold. The last release closes the value after `closeDelayMs`. */
  release: () => void;
  /** How many holders there are now. For tests and diagnostics. */
  holders: () => number;
}

/** Creates a reference-counted value. It does not open anything until the first `acquire()`. */
export function createSharedResource<T>(options: SharedResourceOptions<T>): SharedResource<T> {
  const closeDelayMs = options.closeDelayMs ?? DEFAULT_CLOSE_DELAY_MS;
  let holders = 0;
  let current: Promise<T> | undefined;
  // An open waits for the previous close, so the old value is gone before a new one starts.
  let closing: Promise<void> = Promise.resolve();
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  function cancelClose() {
    clearTimeout(closeTimer);
    closeTimer = undefined;
  }

  function closeIfUnused() {
    closeTimer = undefined;
    if (holders > 0 || current === undefined) return;
    const value = current;
    current = undefined;
    closing = value.then(options.close).catch(() => undefined);
  }

  function open(): Promise<T> {
    const opening = closing.then(options.open);
    opening.catch(() => {
      // Forget a failed open, so the next acquire tries again.
      if (current === opening) current = undefined;
    });
    return opening;
  }

  return {
    acquire() {
      holders += 1;
      cancelClose();
      current ??= open();
      return current;
    },
    release() {
      if (holders === 0) return;
      holders -= 1;
      if (holders === 0) closeTimer = setTimeout(closeIfUnused, closeDelayMs);
    },
    holders: () => holders,
  };
}

export interface SharedGoWasmOptions {
  /** Wait after the last release before closing the module. Default: 0 ms, the next task. */
  closeDelayMs?: number;
  /** Loads a module. Default: `loadGoWasm`. Tests pass a stub. */
  load?: (options: LoadGoWasmOptions) => Promise<GoWasmModule>;
}

/**
 * Loads each Go module once per namespace and shares it. Do not call `close()` on a shared
 * module: call `release(namespace)`, and the last release closes it.
 */
export interface SharedGoWasm {
  /**
   * Loads the module for `options.namespace`, or returns the loaded one. Later calls with
   * the same namespace reuse the first call's options.
   */
  acquire: (options: LoadGoWasmOptions) => Promise<GoWasmModule>;
  /** Gives up one hold on a namespace. Unknown namespaces are ignored. */
  release: (namespace: string) => void;
  /** How many holders a namespace has now. For tests and diagnostics. */
  holders: (namespace: string) => number;
}

/**
 * Creates a loader that shares one module per namespace. `loadGoWasm` refuses a namespace
 * that is taken, so a component that mounts twice would otherwise collide, or compile the
 * module again under a new name. Framework-agnostic: acquire on mount, release on unmount.
 *
 * ```ts
 * const shared = createSharedGoWasm();
 * // mount
 * const policy = await shared.acquire({ source: fetch(url), namespace: 'goPolicy' });
 * // unmount
 * shared.release('goPolicy');
 * ```
 */
export function createSharedGoWasm(options: SharedGoWasmOptions = {}): SharedGoWasm {
  const load = options.load ?? loadGoWasm;
  const resources = new Map<string, SharedResource<GoWasmModule>>();

  function resourceFor(loadOptions: LoadGoWasmOptions): SharedResource<GoWasmModule> {
    const existing = resources.get(loadOptions.namespace);
    if (existing !== undefined) return existing;
    const created = createSharedResource({
      open: () => load(loadOptions),
      close: module => module.close(),
      ...(options.closeDelayMs === undefined ? {} : { closeDelayMs: options.closeDelayMs }),
    });
    resources.set(loadOptions.namespace, created);
    return created;
  }

  return {
    acquire: loadOptions => resourceFor(loadOptions).acquire(),
    release(namespace) {
      resources.get(namespace)?.release();
    },
    holders: namespace => resources.get(namespace)?.holders() ?? 0,
  };
}
