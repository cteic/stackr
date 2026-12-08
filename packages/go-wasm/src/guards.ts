/** A type guard: the only way a value from WebAssembly gets a type. */
export type Guard<T> = (value: unknown) => value is T;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

/**
 * A finite number. `NaN`, `Infinity` and `-Infinity` fail, because a Go `float64` that
 * holds one of them is almost always a bug, not data.
 */
export function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * An integer JavaScript represents exactly: between `-(2 ** 53 - 1)` and `2 ** 53 - 1`.
 * Every number from Go crosses as a float64, so a larger Go integer arrives rounded. This
 * guard rejects the values that may have been rounded. Send such values as decimal strings.
 */
export function isSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value);
}

/** Builds a guard that also accepts `undefined`, for an optional field. */
export function isOptional<T>(guard: Guard<T>): Guard<T | undefined> {
  return (value: unknown): value is T | undefined => value === undefined || guard(value);
}

/** A value a literal guard can match with `===`. */
export type Literal = string | number | boolean | null;

/**
 * Builds a guard for a union of literals: `isOneOf(['error', 'warning'])` accepts exactly
 * those two strings and narrows to `'error' | 'warning'`.
 */
export function isOneOf<const T extends readonly Literal[]>(values: T): Guard<T[number]> {
  return (value: unknown): value is T[number] => values.some(allowed => allowed === value);
}

/** One guard per property of `T`. */
export type Shape<T> = { readonly [K in keyof T]-?: Guard<T[K]> };

/**
 * Builds a guard for an object from one guard per property. Extra properties pass, so the
 * Go side can add a field without breaking an older page. For an optional property, use
 * `isOptional`: a missing key reads as `undefined`.
 *
 * ```ts
 * const isFinding = isShape({ rule: isString, line: isOptional(isSafeInteger) });
 * ```
 */
export function isShape<T extends object>(shape: Shape<T>): Guard<T> {
  const keys = Reflect.ownKeys(shape);
  return (value: unknown): value is T =>
    isRecord(value) &&
    keys.every(key => {
      const guard: unknown = Reflect.get(shape, key);
      return isCallable(guard) && guard(Reflect.get(value, key)) === true;
    });
}

/** A function value whose arguments and result are still unchecked. */
export type Callable = (...args: unknown[]) => unknown;

export function isCallable(value: unknown): value is Callable {
  return typeof value === 'function';
}

/** Builds a guard for an array whose every item passes `item`. */
export function isArrayOf<T>(item: Guard<T>): Guard<T[]> {
  return (value: unknown): value is T[] => Array.isArray(value) && value.every(item);
}

/** The ready payload the Go side passes to `ready(info)`. */
export interface ReadyInfo {
  goVersion: string;
}

export function isReadyInfo(value: unknown): value is ReadyInfo {
  return isRecord(value) && isString(value.goVersion);
}

/** The error half of a call result: `{ ok: false, error: { code, message } }`. */
export interface CallFailure {
  ok: false;
  error: { code: string; message: string };
}

export function isCallFailure(value: unknown): value is CallFailure {
  return (
    isRecord(value) &&
    value.ok === false &&
    isRecord(value.error) &&
    isString(value.error.code) &&
    isString(value.error.message)
  );
}

/** The success half of a call result: `{ ok: true, value }`, with `value` still unchecked. */
export interface CallSuccess {
  ok: true;
  value: unknown;
}

export function isCallSuccess(value: unknown): value is CallSuccess {
  return isRecord(value) && value.ok === true && 'value' in value;
}

/** The parts of the `Go` class from `wasm_exec.js` this package uses. */
export interface GoRuntime {
  argv: string[];
  importObject: WebAssembly.Imports;
  run: (instance: WebAssembly.Instance) => Promise<void>;
}

export function isGoRuntime(value: unknown): value is GoRuntime {
  return (
    isRecord(value) &&
    Array.isArray(value.argv) &&
    isRecord(value.importObject) &&
    typeof value.run === 'function'
  );
}
