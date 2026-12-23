/**
 * Tells a Solana transaction message from a text message, so `signMessage`
 * never signs bytes a validator would accept as a transaction. Solana signs
 * both the same way, with no prefix to tell them apart.
 *
 * This reads only the layout: header, account keys, blockhash, instructions
 * and, for v0, address table lookups, with nothing left over. It does not
 * judge what the instructions do.
 */

interface Cursor {
  bytes: Uint8Array;
  offset: number;
}

function readU8(cursor: Cursor): number {
  const value = cursor.bytes[cursor.offset];
  if (value === undefined) throw new Error('unexpected end');
  cursor.offset += 1;
  return value;
}

function skip(cursor: Cursor, length: number): void {
  if (cursor.offset + length > cursor.bytes.length) throw new Error('unexpected end');
  cursor.offset += length;
}

function readCompactU16(cursor: Cursor): number {
  const b0 = readU8(cursor);
  if ((b0 & 0x80) === 0) return b0;
  const b1 = readU8(cursor);
  if ((b1 & 0x80) === 0) return (b0 & 0x7f) | (b1 << 7);
  const b2 = readU8(cursor);
  if ((b2 & 0xfc) !== 0) throw new Error('invalid compact-u16');
  return (b0 & 0x7f) | ((b1 & 0x7f) << 7) | (b2 << 14);
}

const PUBLIC_KEY_BYTES = 32;
const BLOCKHASH_BYTES = 32;

export function isSolTransactionMessage(bytes: Uint8Array): boolean {
  try {
    const cursor: Cursor = { bytes, offset: 0 };
    const first = bytes[0];
    if (first === undefined) return false;

    let isVersioned = false;
    if ((first & 0x80) !== 0) {
      if ((first & 0x7f) !== 0) return false;
      isVersioned = true;
      cursor.offset = 1;
    }

    const requiredSignatures = readU8(cursor);
    const readonlySigned = readU8(cursor);
    const readonlyUnsigned = readU8(cursor);
    if (requiredSignatures < 1 || readonlySigned >= requiredSignatures) return false;

    const accountCount = readCompactU16(cursor);
    if (accountCount < requiredSignatures || readonlyUnsigned > accountCount - requiredSignatures) {
      return false;
    }
    skip(cursor, accountCount * PUBLIC_KEY_BYTES);
    skip(cursor, BLOCKHASH_BYTES);

    const instructionCount = readCompactU16(cursor);
    for (let i = 0; i < instructionCount; i += 1) {
      skip(cursor, 1);
      skip(cursor, readCompactU16(cursor));
      skip(cursor, readCompactU16(cursor));
    }

    if (isVersioned) {
      const lookupCount = readCompactU16(cursor);
      for (let i = 0; i < lookupCount; i += 1) {
        skip(cursor, PUBLIC_KEY_BYTES);
        skip(cursor, readCompactU16(cursor));
        skip(cursor, readCompactU16(cursor));
      }
    }

    return cursor.offset === bytes.length;
  } catch {
    return false;
  }
}
