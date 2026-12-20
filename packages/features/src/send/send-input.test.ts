import { describe, expect, it } from 'vitest';

import {
  formatBaseUnitsShort,
  isSendChain,
  parseDecimalToBaseUnits,
  SEND_CHAIN_DECIMALS,
  SEND_CHAINS,
  validateSendInput,
} from './send-input.js';

const ETH_RECIPIENT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const SOL_RECIPIENT = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const SUI_RECIPIENT = '0x1111111111111111111111111111111111111111111111111111111111111111';

describe('shared headless send-input helpers', () => {
  it('exposes exact decimals and runtime guard for all 5 native send chains', () => {
    expect(SEND_CHAINS).toEqual(['btc', 'stx', 'eth', 'sol', 'sui']);
    expect(SEND_CHAIN_DECIMALS).toEqual({
      btc: 8,
      stx: 6,
      eth: 18,
      sol: 9,
      sui: 9,
    });
    expect(isSendChain('btc')).toBe(true);
    expect(isSendChain('stx')).toBe(true);
    expect(isSendChain('eth')).toBe(true);
    expect(isSendChain('sol')).toBe(true);
    expect(isSendChain('sui')).toBe(true);
    expect(isSendChain('doge')).toBe(false);
    expect(isSendChain(undefined)).toBe(false);
  });

  it('parses decimal amounts into exact BigInt base units without float drift', () => {
    expect(parseDecimalToBaseUnits('1', 8)).toBe(100_000_000n);
    expect(parseDecimalToBaseUnits('0.00000001', 8)).toBe(1n);
    expect(parseDecimalToBaseUnits('.5', 6)).toBe(500_000n);
    expect(parseDecimalToBaseUnits('12.345678', 6)).toBe(12_345_678n);
    expect(parseDecimalToBaseUnits('0.000000000000000001', 18)).toBe(1n);
    expect(parseDecimalToBaseUnits('1.5', 18)).toBe(1_500_000_000_000_000_000n);
    expect(parseDecimalToBaseUnits('0.000000001', 9)).toBe(1n);
    expect(parseDecimalToBaseUnits('0', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('0', 8, { allowZero: true })).toBe(0n);
    expect(parseDecimalToBaseUnits('-1', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('1e-5', 8)).toBeNull();
    expect(parseDecimalToBaseUnits('0.1234567', 6)).toBeNull();
    expect(parseDecimalToBaseUnits('0.1234567891', 9)).toBeNull();
    expect(parseDecimalToBaseUnits('1', -1)).toBeNull();
  });

  it('formats base units back to compact decimal strings', () => {
    expect(formatBaseUnitsShort(10_000_000n, 8)).toBe('0.1');
    expect(formatBaseUnitsShort(180n, 6)).toBe('0.00018');
    expect(formatBaseUnitsShort(1_000_000n, 6)).toBe('1');
    expect(formatBaseUnitsShort(21_000_000_000_000n, 18)).toBe('0.000021');
    expect(formatBaseUnitsShort(5_000n, 9)).toBe('0.000005');
  });

  it('accepts an amount typed with no leading zero, such as .5', () => {
    expect(
      validateSendInput({
        chain: 'stx',
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountText: '.5',
      })
    ).toEqual({
      ok: true,
      recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      baseUnits: 500_000n,
    });
    expect(
      validateSendInput({
        chain: 'stx',
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountText: '.',
      }).ok
    ).toBe(false);
  });

  it('validates BTC, STX, ETH, SOL, and SUI recipients and amounts', () => {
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
    expect(
      validateSendInput({
        chain: 'eth',
        recipient: ` ${ETH_RECIPIENT} `,
        amountText: '0.123456789012345678',
      })
    ).toEqual({
      ok: true,
      recipient: ETH_RECIPIENT,
      baseUnits: 123_456_789_012_345_678n,
    });
    expect(
      validateSendInput({
        chain: 'sol',
        recipient: SOL_RECIPIENT,
        amountText: '1.25',
      })
    ).toEqual({
      ok: true,
      recipient: SOL_RECIPIENT,
      baseUnits: 1_250_000_000n,
    });
    expect(
      validateSendInput({
        chain: 'sui',
        recipient: SUI_RECIPIENT,
        amountText: '3.000000001',
      })
    ).toEqual({
      ok: true,
      recipient: SUI_RECIPIENT,
      baseUnits: 3_000_000_001n,
    });

    expect(validateSendInput({ chain: 'eth', recipient: '   ', amountText: '1' })).toEqual({
      ok: false,
      error: 'Enter a recipient address.',
    });
    expect(validateSendInput({ chain: 'btc', recipient: 'bad', amountText: '0.1' }).ok).toBe(false);
    expect(validateSendInput({ chain: 'eth', recipient: '0x1234', amountText: '0.1' }).ok).toBe(
      false
    );
    expect(validateSendInput({ chain: 'sol', recipient: '0x1234', amountText: '0.1' }).ok).toBe(
      false
    );
    expect(validateSendInput({ chain: 'sui', recipient: ETH_RECIPIENT, amountText: '1' }).ok).toBe(
      false
    );
    expect(
      validateSendInput({
        chain: 'stx',
        recipient: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
        amountText: '0',
      }).ok
    ).toBe(false);
    expect(
      validateSendInput({
        chain: 'eth',
        recipient: ETH_RECIPIENT,
        amountText: '0.0000000000000000001',
      }).ok
    ).toBe(false);
    expect(
      validateSendInput({
        chain: 'sol',
        recipient: SOL_RECIPIENT,
        amountText: '0.0000000001',
      }).ok
    ).toBe(false);
    expect(
      validateSendInput({
        chain: 'sui',
        recipient: SUI_RECIPIENT,
        amountText: '-2',
      }).ok
    ).toBe(false);
  });
});
