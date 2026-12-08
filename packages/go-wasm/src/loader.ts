import {
  GoCallError,
  GoExitError,
  GoRuntimeMissingError,
  GoVersionMismatchError,
  GoWasmError,
  loaderErrorCode,
} from './errors.ts';
import {
  isCallFailure,
  isCallSuccess,
  isGoRuntime,
  isReadyInfo,
  isRecord,
  type GoRuntime,
  type Guard,
  type ReadyInfo,
} from './guards.ts';
import { assertImportsProvided, compileWasm, type WasmSource } from './instantiate.ts';

export interface LoadGoWasmOptions {
  /** The compiled Go program: a `fetch()` response, a promise of one, or its bytes. */
  source: WasmSource;
  /** Global name of the object the Go side registers its functions on. */
  namespace: string;
  /** `runtime.Version()` of the toolchain that built `wasm_exec.js`, for example `go1.27.4`. */
  expectedGoVersion?: string;
  /**
   * Subresource Integrity digest of the module, such as `manifest.wasm.integrity`. The
   * loader checks it before compiling, and throws `GoIntegrityError` on a mismatch.
   */
  integrity?: string;
  /** How long to wait for the Go side to call `ready`. Default: 10 seconds. */
  readyTimeoutMs?: number;
}

/** How long a load took, in milliseconds from `performance.now()`. */
export interface LoadTiming {
  /** Fetch, compile and instantiate the module. */
  readonly compileMs: number;
  /** From starting the Go program to its `ready` call: Go's own start-up. */
  readonly readyMs: number;
  /** The whole `loadGoWasm` call, for a time-to-ready metric. */
  readonly totalMs: number;
}

export interface GoWasmModule {
  /** The Go version the module reported when it became ready. */
  readonly goVersion: string;
  /** How long the load took. Report `totalMs` as the module's time to ready. */
  readonly timing: LoadTiming;
  /** Calls a Go function and returns its value once `guard` accepts it. */
  call: <T>(name: string, args: readonly unknown[], guard: Guard<T>) => T;
  /** Asks the Go side to shut down and waits for the program to exit. Safe to call twice. */
  close: () => Promise<void>;
}

const DEFAULT_READY_TIMEOUT_MS = 10_000;
const FAILED_LOAD_SHUTDOWN_GRACE_MS = 1_000;

/**
 * Loads a Go program built with `GOOS=js GOARCH=wasm` and resolves once it signals ready.
 * Load the matching `wasm_exec.js` first: `@cteic/go-wasm/node` does that in Node, and a
 * browser page loads it with a script tag.
 */
export async function loadGoWasm(options: LoadGoWasmOptions): Promise<GoWasmModule> {
  assertNamespaceAvailable(options.namespace);
  const startedAt = performance.now();
  const runtime = createRuntime();
  const module = await compileWasm(options.source, options.integrity);
  assertImportsProvided(module, runtime.importObject);
  const instance = await WebAssembly.instantiate(module, runtime.importObject);
  const compiledAt = performance.now();

  assertNamespaceAvailable(options.namespace);
  const namespace: Record<string, unknown> = {};
  const ready = waitForReady(namespace, options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS);
  Reflect.set(globalThis, options.namespace, namespace);
  runtime.argv = ['js', options.namespace];
  const session = startSession({
    namespace,
    globalName: options.namespace,
    run: runtime.run(instance),
  });

  try {
    const info = await Promise.race([
      ready.promise,
      session.exited.then(exitedEarly, exitedWithError),
    ]);
    const readyAt = performance.now();
    checkVersion(info.goVersion, options.expectedGoVersion);
    return createModule(session, info, {
      compileMs: compiledAt - startedAt,
      readyMs: readyAt - compiledAt,
      totalMs: readyAt - startedAt,
    });
  } catch (error) {
    await session.stop(FAILED_LOAD_SHUTDOWN_GRACE_MS);
    throw error;
  } finally {
    ready.cancel();
  }
}

function assertNamespaceAvailable(name: string) {
  if (Reflect.has(globalThis, name)) {
    throw new GoWasmError(`globalThis.${name} already exists. Pick another namespace.`);
  }
}

function createRuntime(): GoRuntime {
  const constructor: unknown = Reflect.get(globalThis, 'Go');
  if (typeof constructor !== 'function') throw new GoRuntimeMissingError();
  const runtime: unknown = Reflect.construct(constructor, []);
  if (!isGoRuntime(runtime)) {
    throw new GoVersionMismatchError(
      'globalThis.Go does not look like the Go class from wasm_exec.js.',
    );
  }
  return runtime;
}

function waitForReady(namespace: Record<string, unknown>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const promise = new Promise<ReadyInfo>((resolve, reject) => {
    namespace.ready = (info: unknown) => {
      if (isReadyInfo(info)) resolve(info);
      else
        reject(new GoVersionMismatchError('The Go side called ready without a goVersion string.'));
    };
    timer = setTimeout(() => {
      reject(new GoExitError(`The Go program did not call ready within ${String(timeoutMs)} ms.`));
    }, timeoutMs);
  });
  return {
    promise,
    cancel: () => {
      clearTimeout(timer);
    },
  };
}

function exitedEarly(): never {
  throw new GoExitError('The Go program exited before it called ready. Check its stderr.');
}

function exitedWithError(cause: unknown): never {
  throw new GoExitError('The Go program crashed before it called ready.', { cause });
}

function checkVersion(actual: string, expected: string | undefined) {
  if (expected !== undefined && actual !== expected) {
    throw new GoVersionMismatchError(
      `The module was built with ${actual}, but wasm_exec.js is from ${expected}. Rebuild one of them.`,
    );
  }
}

interface SessionParts {
  namespace: Record<string, unknown>;
  globalName: string;
  run: Promise<void>;
}

interface Session {
  namespace: Record<string, unknown>;
  exited: Promise<void>;
  /** Shuts Go down if it still runs, then removes the global. Never throws. */
  stop: (graceMs?: number) => Promise<void>;
}

function startSession({ namespace, globalName, run }: SessionParts): Session {
  let hasExited = false;
  const exited = run.finally(() => {
    hasExited = true;
  });
  // A crash after ready surfaces through calls and close, not as an unhandled rejection.
  exited.catch(() => undefined);
  let stopping: Promise<void> | undefined;
  async function stopOnce(graceMs?: number) {
    try {
      const shutdown = namespace.shutdown;
      if (!hasExited && typeof shutdown === 'function') {
        Reflect.apply(shutdown, namespace, []);
        await waitForExit(exited, graceMs);
      }
    } catch {
      // The program already exited or crashed. Either way it no longer runs.
    } finally {
      if (Reflect.get(globalThis, globalName) === namespace) {
        Reflect.deleteProperty(globalThis, globalName);
      }
    }
  }
  return {
    namespace,
    exited,
    stop(graceMs) {
      stopping ??= stopOnce(graceMs);
      return stopping;
    },
  };
}

// A failed load cannot wait forever for a hung runtime. A normal close
// still waits for the runtime to exit, since the caller owns that lifecycle.
async function waitForExit(exited: Promise<void>, graceMs: number | undefined) {
  if (graceMs === undefined) {
    await exited;
    return;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      exited,
      new Promise<void>(resolve => {
        timer = setTimeout(resolve, graceMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function createModule(session: Session, info: ReadyInfo, timing: LoadTiming): GoWasmModule {
  let isClosed = false;
  return {
    goVersion: info.goVersion,
    timing,
    call<T>(name: string, args: readonly unknown[], guard: Guard<T>): T {
      if (isClosed) throw new GoCallError(loaderErrorCode.closed, 'The module is closed.');
      return callGo({ namespace: session.namespace, name, args }, guard);
    },
    close() {
      isClosed = true;
      return session.stop();
    },
  };
}

interface Call {
  namespace: Record<string, unknown>;
  name: string;
  args: readonly unknown[];
}

function callGo<T>({ namespace, name, args }: Call, guard: Guard<T>): T {
  const target = namespace[name];
  if (typeof target !== 'function') {
    throw new GoCallError(loaderErrorCode.notFound, `The Go side registered no function ${name}.`);
  }
  const result: unknown = Reflect.apply(target, namespace, args);
  if (isCallFailure(result)) throw new GoCallError(result.error.code, result.error.message);
  if (!isCallSuccess(result)) {
    throw new GoCallError(
      loaderErrorCode.badResult,
      `${name} returned ${describe(result)}, not {ok, value}.`,
    );
  }
  if (!guard(result.value)) {
    throw new GoCallError(
      loaderErrorCode.badResult,
      `${name} returned a value its guard rejected.`,
    );
  }
  return result.value;
}

function describe(value: unknown): string {
  if (isRecord(value)) return `an object with keys ${Object.keys(value).join(', ')}`;
  return typeof value;
}
