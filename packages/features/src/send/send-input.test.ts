import { describe, expect, it } from 'vitest';

import { formatBaseUnitsShort, parseDecimalToBaseUnits, validateSendInput } from './send-input.js';

describe('shared headless send-input helpers', () => {
  it('parses decimal amounts into exact BigInt base units without float drift', () => {
    expect(parseDecimalToBaseUnits('1', 8)).toBe(100_000_000n);
    expect(parseDecimalToBaseUnits('0.00000001', 8)).toBe(1n);
    expect(parseDecimalToBaseUnits('.5', 6)).toBe(500_000n);
    expect(parseDecimalToBaseUnits('12.345678', 6)).toBe(12_345_678n);
    expect(parseDecimalToBaseUnits('0', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('0', 8, { allowZero: true })).toBe(0n);
    expect(parseDecimalToBaseUnits('-1', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('1e-5', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('0.1234567', 6)).toBeNull();
    expect(parseDecimalToBaseUnits('1', -1)).toBeNull();
  });

  it('formats base units back to compact decimal strings', () => {
    expect(formatBaseUnitsShort(10_000_000n, 8)).toBe('0.1');
    expect(formatBaseUnitsShort(180n, 6)).toBe('0.00018');
    expect(formatBaseUnitsShort(1_000_000n, 6)).toBe('1');
  });

  it('validates BTC and STX recipients and amounts', () => {
    expect(
      validateSendInput({
        chain: 'btc',
        recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
        amountText: '0.001',
      })
    ).toEqual({
      ok: true,
      recipient: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
      baseUnits: 100_000n,
    });
    expect(
      validateSendInput({
        chain: 'stx',
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountText: '2.5',
      })
    ).toEqual({
      ok: true,
      recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      baseUnits: 2_500_000n,
    });
    expect(validateSendInput({ chain: 'btc', recipient: 'bad', amountText: '0.1' }).ok).toBe(false);
    expect(
      validateSendInput({
        chain: 'stx',
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountText: '0',
      }).ok
    ).toBe(false);
  });
});
