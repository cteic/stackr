export type ValidMnemonicWordCount = 12 | 15 | 18 | 21 | 24;

export const VALID_MNEMONIC_WORD_COUNTS: readonly ValidMnemonicWordCount[] = [12, 15, 18, 21, 24];

const VALID_MNEMONIC_WORD_COUNT_SET: ReadonlySet<number> = new Set(VALID_MNEMONIC_WORD_COUNTS);

export type RestorePhraseValidation =
  { ok: true; phrase: string; wordCount: number } | { ok: false; error: string; wordCount: number };

/**
 * Canonicalise pasted or typed recovery-phrase text: NFKD-normalise, trim,
 * lowercase, and collapse any run of whitespace (spaces, tabs, newlines) into
 * single spaces.
 */
export function normalizeMnemonicInput(raw: string): string {
  return raw.normalize('NFKD').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function countMnemonicWords(raw: string): number {
  const normalized = normalizeMnemonicInput(raw);
  if (normalized.length === 0) return 0;
  return normalized.split(' ').length;
}

function isValidWordCount(count: number): boolean {
  return VALID_MNEMONIC_WORD_COUNT_SET.has(count);
}

/**
 * Validate a user-entered BIP-39 recovery phrase before attempting any keystore
 * mutation. Never echoes phrase contents in error messages.
 */
export function validateRestorePhrase(
  raw: string,
  validate: (phrase: string) => boolean
): RestorePhraseValidation {
  const phrase = normalizeMnemonicInput(raw);
  const wordCount = phrase.length === 0 ? 0 : phrase.split(' ').length;

  if (wordCount === 0) {
    return {
      ok: false,
      error: 'Enter your 12- or 24-word recovery phrase.',
      wordCount,
    };
  }

  if (!isValidWordCount(wordCount)) {
    return {
      ok: false,
      error: `Expected 12, 15, 18, 21 or 24 words (entered ${wordCount}).`,
      wordCount,
    };
  }

  if (!validate(phrase)) {
    return {
      ok: false,
      error: 'Recovery phrase is not valid. Check the spelling and order of the words.',
      wordCount,
    };
  }

  return { ok: true, phrase, wordCount };
}
