import { hexToBytes, sha256 } from 'viem';

function readVarInt(bytes: Uint8Array, offset: number): { value: number; next: number } {
  const first = bytes[offset];
  if (first === undefined) throw new Error('truncated varint');
  if (first < 0xfd) return { value: first, next: offset + 1 };
  let width = 8;
  if (first === 0xfd) width = 2;
  if (first === 0xfe) width = 4;
  if (offset + 1 + width > bytes.length) throw new Error('truncated varint');
  let value = 0;
  for (let i = width - 1; i >= 0; i -= 1) {
    value = value * 256 + (bytes[offset + 1 + i] ?? 0);
  }
  if (!Number.isSafeInteger(value)) throw new Error('varint too large');
  return { value, next: offset + 1 + width };
}

function skip(bytes: Uint8Array, offset: number, length: number): number {
  const next = offset + length;
  if (next > bytes.length) throw new Error('truncated transaction');
  return next;
}

/**
 * The txid of a raw Bitcoin transaction: the double SHA-256 of the
 * serialisation without witness data, byte-reversed. Throws when the hex is
 * not a well-formed transaction.
 */
export function btcTxidFromRawHex(rawTxHex: string): string {
  const bytes = hexToBytes(`0x${rawTxHex.replace(/^0[xX]/, '')}`);
  let offset = skip(bytes, 0, 4);
  const segwit = bytes[4] === 0x00 && bytes[5] === 0x01;
  if (segwit) offset = skip(bytes, offset, 2);
  const bodyStart = offset;

  const inputs = readVarInt(bytes, offset);
  offset = inputs.next;
  for (let i = 0; i < inputs.value; i += 1) {
    offset = skip(bytes, offset, 36);
    const script = readVarInt(bytes, offset);
    offset = skip(bytes, script.next, script.value + 4);
  }
  const outputs = readVarInt(bytes, offset);
  offset = outputs.next;
  for (let i = 0; i < outputs.value; i += 1) {
    offset = skip(bytes, offset, 8);
    const script = readVarInt(bytes, offset);
    offset = skip(bytes, script.next, script.value);
  }
  const bodyEnd = offset;

  if (segwit) {
    for (let i = 0; i < inputs.value; i += 1) {
      const items = readVarInt(bytes, offset);
      offset = items.next;
      for (let j = 0; j < items.value; j += 1) {
        const item = readVarInt(bytes, offset);
        offset = skip(bytes, item.next, item.value);
      }
    }
  }
  if (offset + 4 !== bytes.length) throw new Error('unexpected transaction length');

  const stripped = new Uint8Array(4 + (bodyEnd - bodyStart) + 4);
  stripped.set(bytes.subarray(0, 4), 0);
  stripped.set(bytes.subarray(bodyStart, bodyEnd), 4);
  stripped.set(bytes.subarray(offset, offset + 4), 4 + (bodyEnd - bodyStart));

  const hash = sha256(sha256(stripped, 'bytes'), 'bytes');
  return Array.from(hash)
    .reverse()
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** The txid, or `undefined` when the bytes do not parse as a transaction. */
export function tryBtcTxidFromRawHex(rawTxHex: string): string | undefined {
  try {
    return btcTxidFromRawHex(rawTxHex);
  } catch {
    return undefined;
  }
}
