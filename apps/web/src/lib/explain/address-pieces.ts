import type { DifferingRange } from '@stackr/features/safety';

export interface AddressPiece {
  text: string;
  differs: boolean;
}

export function addressPieces(
  address: string,
  differing: readonly DifferingRange[]
): AddressPiece[] {
  const pieces: AddressPiece[] = [];
  let at = 0;
  for (const range of differing) {
    const start = Math.min(Math.max(range.start, at), address.length);
    const end = Math.min(range.end, address.length);
    if (start > at) pieces.push({ text: address.slice(at, start), differs: false });
    if (end > start) pieces.push({ text: address.slice(start, end), differs: true });
    at = Math.max(at, end, start);
  }
  if (at < address.length) pieces.push({ text: address.slice(at), differs: false });
  return pieces;
}
