import { describe, expect, it } from 'vitest';

import { opReturnData, opReturnText } from './op-return.js';

function hex(text: string): string {
  return Array.from(new TextEncoder().encode(text), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

describe('opReturnText', () => {
  it('reads a direct push', () => {
    expect(opReturnText(`6a05${hex('hello')}`)).toBe('hello');
  });

  it('reads OP_PUSHDATA1 and joins several pushes', () => {
    const long = 'x'.repeat(80);
    expect(opReturnText(`6a4c50${hex(long)}02${hex('ok')}`)).toBe(`${long}ok`);
  });

  it('reads OP_PUSHDATA2', () => {
    const long = 'y'.repeat(300);
    expect(opReturnText(`6a4d2c01${hex(long)}`)).toBe(long);
  });

  it('returns hidden characters as they are, for the safety check to reveal', () => {
    expect(opReturnText(`6a05${hex('a\u202Eb')}`)).toBe('a\u202Eb');
  });

  it('reads past an empty OP_0 push', () => {
    expect(opReturnText(`6a0001${hex('h')}`)).toBe('h');
  });

  it('keeps a leading byte order mark, for the safety check to reveal', () => {
    expect(opReturnText(`6a04${hex('\u{FEFF}a')}`)).toBe('\u{FEFF}a');
  });

  it('refuses bytes that are not UTF-8', () => {
    expect(opReturnText('6a02ff00')).toBeUndefined();
  });

  it('refuses a push that runs past the end', () => {
    expect(opReturnData('6a0561')).toBeUndefined();
  });

  it('ignores scripts that are not OP_RETURN', () => {
    expect(opReturnText('0014751e76e8199196d454941c45d1b3a323f1433bd6')).toBeUndefined();
  });

  it('returns nothing for a bare OP_RETURN', () => {
    expect(opReturnText('6a')).toBeUndefined();
  });

  it('refuses an opcode other than a push', () => {
    expect(opReturnData('6a51')).toBeUndefined();
  });
});
