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

export interface DifferingRange {
  start: number;
  end: number;
}

export interface LookAlikeMatch {
  owned: OwnedAddress;
  leading: number;
  trailing: number;
  differing: DifferingRange[];
}

export interface AddressLookAlike {
  find: (candidate: string, owned: readonly OwnedAddress[]) => LookAlikeMatch | undefined;
}

export function sameAddress(a: string, b: string): boolean {
  const left = addressShape(a);
  const right = addressShape(b);
  if (left === null || right === null) return a.trim() === b.trim();
  return (
    left.format === right.format && left.fixed === right.fixed && left.compared === right.compared
  );
}

export function toRanges(positions: readonly number[]): DifferingRange[] {
  const ranges: DifferingRange[] = [];
  for (const position of positions) {
    const last = ranges.at(-1);
    if (last !== undefined && last.end === position) last.end = position + 1;
    else ranges.push({ start: position, end: position + 1 });
  }
  return ranges;
}

export function findLookAlike(
  candidate: string,
  owned: readonly OwnedAddress[]
): LookAlikeMatch | undefined {
  if (owned.some((entry) => sameAddress(entry.address, candidate))) return undefined;
  const entry = owned.find((item) => looksAlike(item.address, candidate));
  if (entry === undefined) return undefined;
  const match = lookAlikeMatch(candidate, entry.address);
  return {
    owned: entry,
    leading: match?.leading ?? 0,
    trailing: match?.trailing ?? 0,
    differing: toRanges(differingPositions(candidate, entry.address)),
  };
}

export const addressLookAlike: AddressLookAlike = { find: findLookAlike };
