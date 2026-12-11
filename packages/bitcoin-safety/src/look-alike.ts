export const LOOKALIKE_LEADING_CHARS = 3;
export const LOOKALIKE_TRAILING_CHARS = 3;

export interface AddressShape {
  format: 'segwit' | 'base58';
  fixed: string;
  compared: string;
}

const SEGWIT =
  /^((?:bc|tb|bcrt)1)([qpzry9x8gf2tvdw0s3jn54khce6mua7l])([qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)$/;
const BASE58 = /^([1-9A-HJ-NP-Za-km-z])([1-9A-HJ-NP-Za-km-z]{24,})$/;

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
  leading: number;
  trailing: number;
}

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

export function looksAlike(a: string, b: string): boolean {
  const match = lookAlikeMatch(a, b);
  return (
    match !== null &&
    match.leading >= LOOKALIKE_LEADING_CHARS &&
    match.trailing >= LOOKALIKE_TRAILING_CHARS
  );
}

export function differingPositions(a: string, b: string): readonly number[] {
  const isSegwit = addressShape(a)?.format === 'segwit' && addressShape(b)?.format === 'segwit';
  const x = isSegwit ? a.toLowerCase() : a;
  const y = isSegwit ? b.toLowerCase() : b;
  const length = Math.max(x.length, y.length);
  return Array.from({ length }, (_, index) => index).filter((index) => x[index] !== y[index]);
}
