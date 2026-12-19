import { describe, expect, it, vi } from 'vitest';

import { generateMnemonic, validateMnemonic } from './contracts/signer';
import { countMnemonicWords, normalizeMnemonicInput, validateRestorePhrase } from './restore-flow';

const VALID_12 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const VALID_24 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';

describe('normalizeMnemonicInput', () => {
  it('trims, lowercases, and collapses runs of whitespace and newlines', () => {
    expect(normalizeMnemonicInput('  Abandon\t\tABILITY\n\n  able   About \r\n')).toBe(
      'abandon ability able about'
    );
  });

  it('returns empty string for blank or whitespace-only input', () => {
    expect(normalizeMnemonicInput('')).toBe('');
    expect(normalizeMnemonicInput('   \n\t  ')).toBe('');
  });
});

describe('countMnemonicWords', () => {
  it('returns 0 for blank input', () => {
    expect(countMnemonicWords('')).toBe(0);
    expect(countMnemonicWords('   \n\t  ')).toBe(0);
  });

  it('counts words accurately across mixed whitespace and newlines', () => {
    expect(countMnemonicWords('  one\ntwo\t\tthree   four ')).toBe(4);
    expect(countMnemonicWords(VALID_12)).toBe(12);
    expect(countMnemonicWords(VALID_24)).toBe(24);
  });
});

describe('validateRestorePhrase', () => {
  it('accepts valid 12-word and 24-word phrases including generated ones', () => {
    const res12 = validateRestorePhrase(VALID_12, validateMnemonic);
    expect(res12).toEqual({ ok: true, phrase: VALID_12, wordCount: 12 });

    const res24 = validateRestorePhrase(VALID_24, validateMnemonic);
    expect(res24).toEqual({ ok: true, phrase: VALID_24, wordCount: 24 });

    const generated12 = generateMnemonic(12);
    expect(validateRestorePhrase(generated12, validateMnemonic)).toEqual({
      ok: true,
      phrase: generated12,
      wordCount: 12,
    });

    const generated24 = generateMnemonic(24);
    expect(validateRestorePhrase(generated24, validateMnemonic)).toEqual({
      ok: true,
      phrase: generated24,
      wordCount: 24,
    });
  });

  it('normalizes casing and whitespace before validating', () => {
    const messy = `  ABANDON  abandon\nabandon\tabandon abandon abandon\r\n  Abandon abandon abandon abandon abandon   ABOUT  `;
    const result = validateRestorePhrase(messy, validateMnemonic);
    expect(result).toEqual({ ok: true, phrase: VALID_12, wordCount: 12 });
  });

  it('rejects blank input without calling validate', () => {
    const validate = vi.fn(validateMnemonic);
    const result = validateRestorePhrase('   \n ', validate);

    expect(result.ok).toBe(false);
    expect(result.wordCount).toBe(0);
    expect(validate).not.toHaveBeenCalled();
  });

  it('rejects invalid BIP-39 word counts before calling validate', () => {
    const validate = vi.fn(validateMnemonic);

    for (const count of [1, 6, 11, 13, 14, 16, 17, 19, 20, 22, 23, 25]) {
      validate.mockClear();
      const input = Array.from({ length: count }, () => 'secretword').join(' ');
      const result = validateRestorePhrase(input, validate);

      expect(result.ok).toBe(false);
      expect(result.wordCount).toBe(count);
      if (!result.ok) {
        expect(result.error).toContain(String(count));
        expect(result.error).not.toContain('secretword');
      }
      expect(validate).not.toHaveBeenCalled();
    }
  });

  it('allows all valid BIP-39 lengths (12, 15, 18, 21, 24) and respects validator outcome', () => {
    for (const count of [12, 15, 18, 21, 24]) {
      const input = Array.from({ length: count }, (_, i) => `word${i}`).join(' ');
      const accepted = validateRestorePhrase(input, () => true);
      expect(accepted).toEqual({ ok: true, phrase: input, wordCount: count });

      const rejected = validateRestorePhrase(input, () => false);
      expect(rejected.ok).toBe(false);
      expect(rejected.wordCount).toBe(count);
    }
  });

  it('rejects a 12-word phrase with an invalid checksum and never echoes secret words', () => {
    const badChecksum =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon';
    const result = validateRestorePhrase(badChecksum, validateMnemonic);

    expect(result.ok).toBe(false);
    expect(result.wordCount).toBe(12);
    if (!result.ok) {
      expect(result.error).not.toContain('abandon');
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it('never echoes non-wordlist secret words in checksum validation errors', () => {
    const secretWords = [
      'supersecretalpha',
      'bravotoken',
      'charliekey',
      'deltapass',
      'echoseed',
      'foxtrotpin',
      'golfvault',
      'hotelcode',
      'indigoword',
      'julietlock',
      'kilophrase',
      'limasafe',
    ];
    const result = validateRestorePhrase(secretWords.join(' '), validateMnemonic);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      for (const word of secretWords) {
        expect(result.error.toLowerCase()).not.toContain(word);
      }
    }
  });
});
