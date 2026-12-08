/**
 * Look-alike addresses (address poisoning). An attacker grinds an address that
 * starts and ends like one in your history, hoping you copy it. People check
 * the first and last few characters, so this compares exactly those, per
 * address format:
 * - segwit (bech32 or bech32m, `tb1q...`, `tb1p...`): the prefix up to and
 *   including the witness version character is fixed for every address of that
 *   type, so it must be equal and is not counted; the comparison starts after it.
 * - legacy base58 (`m...`, `n...`, `2...`): the first character comes from the
 *   version byte and is fixed for the type; the comparison starts after it.
 *   `1` is an ordinary base58 character here, not a separator.
 * Two different addresses of the same type look alike when at least
 * LOOKALIKE_LEADING_CHARS characters match at the start of the compared part
 * and LOOKALIKE_TRAILING_CHARS at the end.
 */
export const LOOKALIKE_LEADING_CHARS = 3;
export const LOOKALIKE_TRAILING_CHARS = 3;

export interface AddressShape {
  format: 'segwit' | 'base58';
  /** The part every address of this type shares, such as `tb1q` or `m`. */
  fixed: string;
  /** The rest: what a person compares. */
  compared: string;
}

const SEGWIT =
  /^((?:bc|tb|bcrt)1)([qpzry9x8gf2tvdw0s3jn54khce6mua7l])([qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)$/;
const BASE58 = /^([1-9A-HJ-NP-Za-km-z])([1-9A-HJ-NP-Za-km-z]{24,})$/;

/**
 * Splits an address into its fixed type prefix and the part a person reads.
 * Only the shape is checked, not the checksum: a look-alike must be flagged
 * even when the history holds a mistyped copy. Bech32 is case-insensitive, so
 * it is compared in lower case; base58 is compared exactly.
 */
export function addressShape(text: string): AddressShape | null {
  const value = text.trim();
  const lower = value.toLowerCase();
  const segwit = (value === lower || value === value.toUpperCase()) && SEGWIT.exec(lower);
  if (segwit) {
    const [, prefix = '', version = '', compared = ''] = segwit;
    return { format: 'segwit', fixed: `${prefix}${version}`, compared };
  }
  const base58 = BASE58.exec(value);
  if (base58) {
    const [, version = '', compared = ''] = base58;
    return { format: 'base58', fixed: version, compared };
  }
  return null;
}

export interface LookAlikeMatch {
  /** Characters equal at the start of the compared part. */
  leading: number;
  /** Characters equal at the end, not overlapping the leading run. */
  trailing: number;
}

/** How far two different addresses of the same type match at each end; null otherwise. */
export function lookAlikeMatch(a: string, b: string): LookAlikeMatch | null {
  const first = addressShape(a);
  const second = addressShape(b);
  if (first === null || second === null) return null;
  if (first.format !== second.format || first.fixed !== second.fixed) return null;
  if (first.compared === second.compared) return null;
  const x = first.compared;
  const y = second.compared;
  const limit = Math.min(x.length, y.length);
  let leading = 0;
  while (leading < limit && x[leading] === y[leading]) leading += 1;
  let trailing = 0;
  while (trailing < limit - leading && x[x.length - 1 - trailing] === y[y.length - 1 - trailing])
    trailing += 1;
  return { leading, trailing };
}

/** Same type, same first and last characters a person checks, but a different address. */
export function looksAlike(a: string, b: string): boolean {
  const match = lookAlikeMatch(a, b);
  return (
    match !== null &&
    match.leading >= LOOKALIKE_LEADING_CHARS &&
    match.trailing >= LOOKALIKE_TRAILING_CHARS
  );
}

/**
 * Positions where two addresses differ, for highlighting. Bech32 addresses
 * are compared case-insensitively; anything else exactly.
 */
export function differingPositions(a: string, b: string): readonly number[] {
  const isSegwit = addressShape(a)?.format === 'segwit' && addressShape(b)?.format === 'segwit';
  const x = isSegwit ? a.toLowerCase() : a;
  const y = isSegwit ? b.toLowerCase() : b;
  const length = Math.max(x.length, y.length);
  return Array.from({ length }, (_, index) => index).filter(index => x[index] !== y[index]);
}
