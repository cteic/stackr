import { describe, expect, it } from 'vitest';

import {
  bytesToHex,
  decodeStacksAddress,
  deserializeClarityHex,
  expectOk,
  hexToBytes,
  serializeClarityArg,
  tupleString,
  tupleUint,
  unwrapOptional,
} from './clarity.js';

describe('deserializeClarityHex', () => {
  it('decodes a uint to an exact bigint', () => {
    // 0x01 (uint) + 16-byte big-endian 5
    const value = deserializeClarityHex('0x0100000000000000000000000000000005');
    expect(value).toEqual({ kind: 'uint', value: 5n });
  });

  it('decodes a 128-bit uint without precision loss', () => {
    // 2^80, far beyond Number.MAX_SAFE_INTEGER
    const value = deserializeClarityHex('0x0100000000000100000000000000000000');
    expect(value).toEqual({ kind: 'uint', value: 2n ** 80n });
  });

  it('decodes booleans and (none)', () => {
    expect(deserializeClarityHex('0x03')).toEqual({ kind: 'bool', value: true });
    expect(deserializeClarityHex('0x04')).toEqual({ kind: 'bool', value: false });
    expect(deserializeClarityHex('0x09')).toEqual({ kind: 'optional', value: null });
  });

  it('decodes a hand-built (tuple (a u1)) fixture', () => {
    // 0x0c + count(00000001) + namelen(01) + "a"(61) + uint 1
    const value = deserializeClarityHex('0x0c000000010161' + '0100000000000000000000000000000001');
    expect(value).toEqual({ kind: 'tuple', data: { a: { kind: 'uint', value: 1n } } });
  });

  it('unwraps (ok ...) and (some ...) wrappers', () => {
    const ok = deserializeClarityHex('0x070100000000000000000000000000000007');
    expect(expectOk(ok)).toEqual({ kind: 'uint', value: 7n });

    const some = deserializeClarityHex('0x0a0100000000000000000000000000000009');
    expect(unwrapOptional(some)).toEqual({ kind: 'uint', value: 9n });
  });

  it('throws on (err ...) via expectOk and on trailing bytes', () => {
    const err = deserializeClarityHex('0x080100000000000000000000000000000001');
    expect(() => expectOk(err)).toThrow(/err/);
    // a valid uint followed by a stray byte must not silently decode
    expect(() => deserializeClarityHex('0x010000000000000000000000000000000599')).toThrow(
      /trailing/
    );
  });

  it('throws on an unsupported type prefix', () => {
    expect(() => deserializeClarityHex('0xff')).toThrow(/unsupported/);
  });
});

describe('tupleUint', () => {
  it('reads a named uint field as a bigint', () => {
    const tuple = deserializeClarityHex('0x0c000000010161' + '0100000000000000000000000000000064');
    expect(tupleUint(tuple, 'a')).toBe(100n);
  });

  it('throws when the field is absent', () => {
    const tuple = deserializeClarityHex('0x0c000000010161' + '0100000000000000000000000000000001');
    expect(() => tupleUint(tuple, 'missing')).toThrow(/missing field/);
  });
});

describe('decodeStacksAddress', () => {
  // Ground-truth vector from the reference c32check docs:
  // SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7 -> version 22, hash160 a46f…d39d
  it('decodes the canonical address vector to its version + hash160', () => {
    const { version, hash160 } = decodeStacksAddress('SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7');
    expect(version).toBe(22);
    expect(bytesToHex(hash160)).toBe('a46ff88886c2ef9762d970b4d2c63678835bd39d');
  });

  it('rejects a non-Stacks address', () => {
    expect(() => decodeStacksAddress('0xdeadbeef')).toThrow(/invalid Stacks address/);
  });

  it('preserves leading zero bytes and c32 aliases', () => {
    const { version, hash160 } = decodeStacksAddress('SPO00000000000000000002q6vf78');
    expect(version).toBe(22);
    expect(bytesToHex(hash160)).toBe('00'.repeat(20));
  });

  it.each([
    `SP${'1'.repeat(40)}`, // Longer than the encoded limit.
    `SP${'Z'.repeat(39)}`, // Fits the encoded limit but overflows 24 bytes.
    `SP${'1'.repeat(24)}`, // Decodes to fewer than 24 bytes.
  ])('rejects invalid body size for %s', (address) => {
    expect(() => decodeStacksAddress(address)).toThrow(/invalid Stacks address/);
  });
});

describe('serializeClarityArg', () => {
  it('encodes a standard principal (0x05 + version + hash160)', () => {
    const hex = serializeClarityArg({
      kind: 'standard-principal',
      address: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
    });
    expect(hex).toBe('0x0516a46ff88886c2ef9762d970b4d2c63678835bd39d');
  });

  it('encodes a contract principal (0x06 + … + name)', () => {
    const hex = serializeClarityArg({
      kind: 'contract-principal',
      contractId: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7.foo',
    });
    // 06 + version(16) + hash160 + namelen(03) + "foo"(666f6f)
    expect(hex).toBe('0x0616a46ff88886c2ef9762d970b4d2c63678835bd39d03666f6f');
  });

  it('encodes a uint that round-trips through the decoder', () => {
    const hex = serializeClarityArg({ kind: 'uint', value: 123_456_789n });
    expect(deserializeClarityHex(hex)).toEqual({ kind: 'uint', value: 123_456_789n });
  });

  it('encodes a string-ascii (0x0d + length + bytes) and round-trips it', () => {
    const hex = serializeClarityArg({ kind: 'string-ascii', value: 'STX' });
    // 0d + len(00000003) + "STX"(535458) — the shape the Arkadiko oracle takes.
    expect(hex).toBe('0x0d00000003535458');
    expect(deserializeClarityHex(hex)).toEqual({ kind: 'string', value: 'STX' });
  });

  it('refuses a non-ASCII string-ascii payload', () => {
    expect(() => serializeClarityArg({ kind: 'string-ascii', value: 'stäckr' })).toThrow(
      'not ASCII'
    );
  });

  it('round-trips a list of tuples through encode → decode', () => {
    const hex = serializeClarityArg({
      kind: 'list',
      values: [
        {
          kind: 'tuple',
          data: { asset: { kind: 'uint', value: 1n }, oracle: { kind: 'uint', value: 2n } },
        },
      ],
    });
    const decoded = deserializeClarityHex(hex);
    expect(decoded).toEqual({
      kind: 'list',
      values: [
        {
          kind: 'tuple',
          data: { asset: { kind: 'uint', value: 1n }, oracle: { kind: 'uint', value: 2n } },
        },
      ],
    });
  });
});

describe('clarity decoding of less common values', () => {
  const u16 = (hex: string) => hex.padStart(32, '0');

  it('rejects odd-length and non-hex input', () => {
    expect(() => hexToBytes('0x123')).toThrow('odd-length hex string (3)');
    expect(() => hexToBytes('zz')).toThrow('invalid hex at byte 0');
  });

  it('reads hex without a 0x prefix', () => {
    expect(Array.from(hexToBytes('0aff'))).toEqual([10, 255]);
  });

  it("decodes a negative int from two's complement", () => {
    expect(deserializeClarityHex(`0x00${'ff'.repeat(16)}`)).toEqual({ kind: 'int', value: -1n });
  });

  it('decodes a positive int', () => {
    expect(deserializeClarityHex(`0x00${u16('05')}`)).toEqual({ kind: 'int', value: 5n });
  });

  it('decodes a buffer', () => {
    const value = deserializeClarityHex('0x0200000002abcd');

    expect(value.kind === 'buffer' && bytesToHex(value.bytes)).toBe('abcd');
  });

  it('decodes standard and contract principals with their prefix kept', () => {
    const standard = `05${'16'}${'11'.repeat(20)}`;
    const contract = `06${'16'}${'22'.repeat(20)}02${'6869'}`;

    const decoded = deserializeClarityHex(`0x0b00000002${standard}${contract}`);

    expect(
      decoded.kind === 'list' &&
        decoded.values.map((value) => value.kind === 'principal' && bytesToHex(value.serialized))
    ).toEqual([standard, contract]);
  });

  it('decodes ascii and utf8 strings', () => {
    expect(deserializeClarityHex('0x0d000000026869')).toEqual({ kind: 'string', value: 'hi' });
    expect(deserializeClarityHex('0x0e00000002c3a9')).toEqual({ kind: 'string', value: '\u00e9' });
  });

  it('decodes an (err ...) response without throwing', () => {
    expect(deserializeClarityHex(`0x0801${u16('01')}`)).toEqual({
      kind: 'response',
      ok: false,
      value: { kind: 'uint', value: 1n },
    });
  });

  it('throws on truncated input', () => {
    expect(() => deserializeClarityHex('0x')).toThrow('unexpected end of input');
    expect(() => deserializeClarityHex('0x01ff')).toThrow('unexpected end of input');
  });
});

describe('clarity unwrapping guards', () => {
  const uint = { kind: 'uint', value: 1n } as const;

  it('rejects a non-response in expectOk', () => {
    expect(() => expectOk(uint)).toThrow('expected a response, got uint');
  });

  it('rejects a non-optional in unwrapOptional', () => {
    expect(() => unwrapOptional(uint)).toThrow('expected an optional, got uint');
  });

  it('rejects a non-tuple or non-number field in tupleUint', () => {
    expect(() => tupleUint(uint, 'a')).toThrow('expected a tuple, got uint');
    expect(() =>
      tupleUint({ kind: 'tuple', data: { a: { kind: 'bool', value: true } } }, 'a')
    ).toThrow('tuple field "a" is bool, expected a number');
  });

  it('reads an int field through tupleUint', () => {
    expect(tupleUint({ kind: 'tuple', data: { a: { kind: 'int', value: -3n } } }, 'a')).toBe(-3n);
  });

  it('reads a string field and guards its shape in tupleString', () => {
    const tuple = {
      kind: 'tuple',
      data: { name: { kind: 'string', value: 'sBTC' }, amount: uint },
    } as const;

    expect(tupleString(tuple, 'name')).toBe('sBTC');
    expect(() => tupleString(uint, 'name')).toThrow('expected a tuple, got uint');
    expect(() => tupleString(tuple, 'missing')).toThrow('tuple is missing field "missing"');
    expect(() => tupleString(tuple, 'amount')).toThrow(
      'tuple field "amount" is uint, expected a string'
    );
  });
});

describe('clarity encoding guards', () => {
  it('refuses a negative uint', () => {
    expect(() => serializeClarityArg({ kind: 'uint', value: -1n })).toThrow(
      'cannot encode a negative value as uint'
    );
  });

  it('refuses a uint wider than 128 bits', () => {
    expect(() => serializeClarityArg({ kind: 'uint', value: 1n << 128n })).toThrow(
      'uint exceeds 128 bits'
    );
  });

  it('refuses a contract id without a contract name', () => {
    expect(() =>
      serializeClarityArg({
        kind: 'contract-principal',
        contractId: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      })
    ).toThrow('invalid contract id');
  });

  it('re-emits raw serialized bytes verbatim', () => {
    expect(serializeClarityArg({ kind: 'raw', serialized: Uint8Array.of(9) })).toBe('0x09');
  });

  it('rejects an address whose body has the wrong size', () => {
    expect(() => decodeStacksAddress(`SP${'0'.repeat(30)}`)).toThrow(
      'invalid Stacks address body size'
    );
  });

  it('rejects an address with characters outside the c32 alphabet', () => {
    expect(() => decodeStacksAddress(`SPU${'0'.repeat(30)}`)).toThrow('not a c32-encoded string');
  });
});
