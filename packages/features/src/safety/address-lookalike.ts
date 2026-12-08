/**
 * Address poisoning: an attacker sends a small payment from an address that
 * starts and ends like one of yours, hoping you copy it from your history
 * later. People check the first and last few characters, so a look-alike
 * matches those and differs in the middle.
 *
 * The comparison comes from @cteic/bitcoin-safety's look-alike module, which
 * reads each address by type: bech32 up to its witness version is a fixed
 * prefix, compared without regard to case; base58 has a one-character version
 * and treats "1" as an ordinary character. This file matches a candidate
 * against the user's own addresses and turns the differing positions into
 * ranges to highlight.
 *
 * `AddressLookAlike` is the seam: the published package replaces the
 * vendored copy with no change here.
 */
import {
  addressShape,
  differingPositions,
  lookAlikeMatch,
  looksAlike,
} from '@cteic/bitcoin-safety/look-alike';

export interface OwnedAddress {
  address: string;
  label: string;
}

/** A run of characters that differ, as indices into the candidate address, end exclusive. */
export interface DifferingRange {
  start: number;
  end: number;
}

export interface LookAlikeMatch {
  owned: OwnedAddress;
  /** Characters equal at the start and the end of the compared part. */
  leading: number;
  trailing: number;
  /** Where the candidate differs from the owned address. */
  differing: DifferingRange[];
}

export interface AddressLookAlike {
  /** The first owned address the candidate imitates, or undefined. */
  find: (candidate: string, owned: readonly OwnedAddress[]) => LookAlikeMatch | undefined;
}

/** True when two strings are the same address, compared the way their encoding allows. */
export function sameAddress(a: string, b: string): boolean {
  const left = addressShape(a);
  const right = addressShape(b);
  if (left === null || right === null) return a.trim() === b.trim();
  return (
    left.format === right.format && left.fixed === right.fixed && left.compared === right.compared
  );
}

/** Joins sorted positions into runs: [3, 4, 5, 9] becomes 3 to 6 and 9 to 10. */
export function toRanges(positions: readonly number[]): DifferingRange[] {
  const ranges: DifferingRange[] = [];
  for (const position of positions) {
    const last = ranges.at(-1);
    if (last !== undefined && last.end === position) last.end = position + 1;
    else ranges.push({ start: position, end: position + 1 });
  }
  return ranges;
}

/** Finds the first owned address the candidate imitates: same type, same ends, different middle. */
export function findLookAlike(
  candidate: string,
  owned: readonly OwnedAddress[],
): LookAlikeMatch | undefined {
  if (owned.some(entry => sameAddress(entry.address, candidate))) return undefined;
  const entry = owned.find(item => looksAlike(item.address, candidate));
  if (entry === undefined) return undefined;
  const match = lookAlikeMatch(candidate, entry.address);
  return {
    owned: entry,
    leading: match?.leading ?? 0,
    trailing: match?.trailing ?? 0,
    differing: toRanges(differingPositions(candidate, entry.address)),
  };
}

/** The checker in use. */
export const addressLookAlike: AddressLookAlike = { find: findLookAlike };
