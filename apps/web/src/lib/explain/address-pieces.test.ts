import { describe, expect, it } from 'vitest';

import { addressPieces } from './address-pieces';

function joined(address: string, ranges: Parameters<typeof addressPieces>[1]): string {
  return addressPieces(address, ranges)
    .map((piece) => piece.text)
    .join('');
}

describe('addressPieces', () => {
  it('returns the whole address as one plain piece when nothing differs', () => {
    expect(addressPieces('bc1qabc', [])).toEqual([{ text: 'bc1qabc', differs: false }]);
  });

  it('marks several differing ranges and keeps the text between them', () => {
    expect(
      addressPieces('abcdefgh', [
        { start: 1, end: 3 },
        { start: 5, end: 6 },
      ])
    ).toEqual([
      { text: 'a', differs: false },
      { text: 'bc', differs: true },
      { text: 'de', differs: false },
      { text: 'f', differs: true },
      { text: 'gh', differs: false },
    ]);
  });

  it('marks ranges that touch the start and the end', () => {
    expect(
      addressPieces('abcd', [
        { start: 0, end: 1 },
        { start: 3, end: 4 },
      ])
    ).toEqual([
      { text: 'a', differs: true },
      { text: 'bc', differs: false },
      { text: 'd', differs: true },
    ]);
  });

  it('clips a range that runs past the end of a shorter address', () => {
    expect(addressPieces('abc', [{ start: 2, end: 6 }])).toEqual([
      { text: 'ab', differs: false },
      { text: 'c', differs: true },
    ]);
    expect(addressPieces('abc', [{ start: 4, end: 6 }])).toEqual([{ text: 'abc', differs: false }]);
  });

  it('always gives back the address unchanged when the pieces are joined', () => {
    const address = 'mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn';
    expect(
      joined(address, [
        { start: 17, end: 30 },
        { start: 40, end: 44 },
      ])
    ).toBe(address);
  });
});
