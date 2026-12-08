/**
 * Spots text tricks in untrusted text such as an invoice description: hidden
 * characters, words that imitate Latin text with look-alike letters, and
 * anything that reads as a link. Pure functions, no dependencies; the
 * character classes come from Unicode properties built into JavaScript regular
 * expressions, so they follow the Unicode version of the JavaScript engine.
 *
 * Hidden characters are code points that draw nothing, or that change how the
 * text around them is drawn:
 * - \p{Cc} control characters: C0 and C1, including tab, line feed and carriage return;
 * - \p{Cf} format characters: bidi controls, zero-width characters, tag
 *   characters, interlinear annotation, musical and shorthand format controls;
 * - \p{Zl} and \p{Zp}: line and paragraph separators;
 * - \p{Default_Ignorable_Code_Point}: everything Unicode says to draw as
 *   nothing, including variation selectors, fillers and deprecated format characters;
 * - \p{Cn}, \p{Co}, \p{Cs}: unassigned, private-use and lone surrogate code points;
 * - BLANK_GLYPHS: assigned characters that draw as empty space without being
 *   space, such as U+2800 BRAILLE PATTERN BLANK.
 *
 * A few of these are part of ordinary text and are not flagged when used
 * exactly that way (see `isAttached`): one emoji variation selector after an
 * emoji, one ideographic variation selector after a CJK ideograph, a zero-width
 * joiner inside an emoji sequence, a joiner between two letters of a script
 * that uses it (Arabic, Indic and others, not Latin, Greek or Cyrillic), and the
 * tag characters of the three subdivision flags in Unicode's recommended set.
 */

const HIDDEN = /^[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Cn}\p{Co}\p{Cs}]$/u;
const BLANK_GLYPHS: ReadonlySet<number> = new Set([0x2800]);
const EMOJI_VARIATION = new Set([0xfe0e, 0xfe0f]);
const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const BLACK_FLAG = 0x1f3f4;
const CANCEL_TAG = 0xe007f;
/** Tag letters of the recommended subdivision flags: England, Scotland, Wales. */
const FLAG_TAGS: readonly string[] = ['gbeng', 'gbsct', 'gbwls'];

function isHiddenCodePoint(codePoint: number): boolean {
  return BLANK_GLYPHS.has(codePoint) || HIDDEN.test(String.fromCodePoint(codePoint));
}

/** True for a code point that is hidden wherever it appears, ignoring the allowed sequences. */
export function isInvisibleCodePoint(codePoint: number): boolean {
  return isHiddenCodePoint(codePoint);
}

const is = (pattern: RegExp, codePoint: number | undefined) =>
  codePoint !== undefined && pattern.test(String.fromCodePoint(codePoint));
const EMOJI = /^\p{Emoji}$/u;
const PICTOGRAPH = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]$/u;
const IDEOGRAPH = /^\p{Ideographic}$/u;
const LETTER = /^[\p{L}\p{M}]$/u;
const JOINER_FREE_SCRIPTS =
  /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]$/u;

/** Indexes of hidden code points that belong to an allowed sequence (see the module comment). */
function attachedIndexes(codePoints: readonly number[]): ReadonlySet<number> {
  const attached = new Set<number>();
  codePoints.forEach((codePoint, index) => {
    const before = codePoints[index - 1];
    const after = codePoints[index + 1];
    if (EMOJI_VARIATION.has(codePoint) && is(EMOJI, before) && !isHiddenCodePoint(before ?? 0))
      attached.add(index);
    else if (codePoint >= 0xe0100 && codePoint <= 0xe01ef && is(IDEOGRAPH, before))
      attached.add(index);
    else if (codePoint === ZWJ && isEmojiPart(codePoints, index - 1) && is(PICTOGRAPH, after))
      attached.add(index);
    else if ((codePoint === ZWJ || codePoint === ZWNJ) && joinsLetters(before, after))
      attached.add(index);
    else if (codePoint === BLACK_FLAG) flagTags(codePoints, index).forEach(at => attached.add(at));
  });
  return attached;
}

/** The character before a joiner in an emoji sequence: a pictograph, optionally followed by VS16 or a skin tone. */
function isEmojiPart(codePoints: readonly number[], index: number): boolean {
  const codePoint = codePoints[index];
  if (codePoint === 0xfe0f) return is(PICTOGRAPH, codePoints[index - 1]);
  return is(PICTOGRAPH, codePoint);
}

function joinsLetters(before: number | undefined, after: number | undefined): boolean {
  return (
    is(LETTER, before) &&
    is(LETTER, after) &&
    !is(JOINER_FREE_SCRIPTS, before) &&
    !is(JOINER_FREE_SCRIPTS, after)
  );
}

function flagTags(codePoints: readonly number[], flagIndex: number): readonly number[] {
  for (const letters of FLAG_TAGS) {
    const expected = [...Array.from(letters, letter => 0xe0000 + letter.charCodeAt(0)), CANCEL_TAG];
    const matches = expected.every((tag, offset) => codePoints[flagIndex + 1 + offset] === tag);
    if (matches) return expected.map((_, offset) => flagIndex + 1 + offset);
  }
  return [];
}

/** Each code point of the text, and whether it is a hidden character to flag and mark. */
function classify(text: string): readonly { character: string; isHidden: boolean }[] {
  const characters = Array.from(text);
  const codePoints = characters.map(character => character.codePointAt(0) ?? 0);
  const attached = attachedIndexes(codePoints);
  return characters.map((character, index) => ({
    character,
    isHidden: isHiddenCodePoint(codePoints[index] ?? 0) && !attached.has(index),
  }));
}

/** The text with every flagged hidden character removed. */
function withoutHidden(text: string): string {
  return classify(text)
    .filter(item => !item.isHidden)
    .map(item => item.character)
    .join('');
}

/*
 * Look-alike letters. Two checks, both limited to what they can know:
 * - a word that mixes Latin letters with letters from a script that has Latin
 *   look-alikes (Cyrillic, Greek, Armenian, Cherokee, Coptic, Lisu);
 * - a whole word that reads as Latin without being Latin: styled letters
 *   (mathematical alphanumerics, full-width, circled and other compatibility
 *   forms, found with NFKC), or a word of three or more letters from one of
 *   those scripts made only of letters in LATIN_LOOKALIKES, when no other word
 *   of that script in the text has a letter outside the table (so ordinary
 *   Russian or Greek text is not flagged).
 * LATIN_LOOKALIKES is a hand-picked subset of Unicode's confusables.txt, not
 * the whole file.
 */
const LATIN = /\p{Script=Latin}/u;
const LOOKALIKE_SCRIPTS: readonly RegExp[] = [
  /^\p{Script=Cyrillic}$/u,
  /^\p{Script=Greek}$/u,
  /^\p{Script=Armenian}$/u,
  /^\p{Script=Cherokee}$/u,
  /^\p{Script=Coptic}$/u,
  /^\p{Script=Lisu}$/u,
];
const ANY_LOOKALIKE_SCRIPT =
  /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}\p{Script=Coptic}\p{Script=Lisu}]/u;
const LATIN_LOOKALIKES: ReadonlySet<string> = new Set(
  Array.from(
    // Cyrillic
    '\u{430}\u{441}\u{435}\u{4BB}\u{456}\u{458}\u{4CF}\u{43E}\u{440}\u{51B}\u{455}\u{51D}\u{445}\u{443}\u{501}\u{4AF}' +
      '\u{410}\u{412}\u{415}\u{41A}\u{41C}\u{41D}\u{41E}\u{420}\u{421}\u{422}\u{425}\u{406}\u{408}\u{405}\u{4AE}\u{51A}\u{51C}\u{4C0}' +
      // Greek
      '\u{3B1}\u{3BF}\u{3BD}\u{3B9}\u{3C1}\u{3C5}\u{3BA}\u{3B3}' +
      '\u{391}\u{392}\u{395}\u{396}\u{397}\u{399}\u{39A}\u{39C}\u{39D}\u{39F}\u{3A1}\u{3A4}\u{3A5}\u{3A7}' +
      // Armenian
      '\u{585}\u{57D}\u{570}\u{578}\u{566}\u{581}\u{54F}\u{555}\u{54D}' +
      // Cherokee
      '\u{13AA}\u{13F4}\u{13DF}\u{13AC}\u{13C0}\u{13BB}\u{13AB}\u{13E6}\u{13DE}\u{13B7}\u{13E2}\u{13DA}\u{13A2}\u{13D9}\u{13B3}\u{13C3}\u{13A0}\u{13D2}',
  ),
);
const WORD = /[\p{L}\p{M}\p{Nd}]+/gu;

function words(text: string): readonly string[] {
  return withoutHidden(text).match(WORD) ?? [];
}

function scriptOf(word: string): RegExp | null {
  const letters = Array.from(word).filter(character => /\p{L}/u.test(character));
  return LOOKALIKE_SCRIPTS.find(script => letters.every(letter => script.test(letter))) ?? null;
}

function isAllLookalike(word: string): boolean {
  return Array.from(word).every(
    character => !/\p{L}/u.test(character) || LATIN_LOOKALIKES.has(character),
  );
}

function hasStyledLetters(word: string): boolean {
  return Array.from(word).some(character => {
    if (!/[\p{L}\p{Nd}]/u.test(character)) return false;
    const folded = character.normalize('NFKC');
    return folded !== character && /^[A-Za-z0-9]+$/.test(folded);
  });
}

function hasWholeScriptLookalike(all: readonly string[]): boolean {
  return all.some(word => {
    const script = scriptOf(word);
    if (script === null || Array.from(word).length < 3 || !isAllLookalike(word)) return false;
    const sameScript = all.filter(other => scriptOf(other) === script);
    return sameScript.every(isAllLookalike);
  });
}

/*
 * Links. The text is first folded so disguises match the plain form: hidden
 * characters removed, NFKC applied (full-width and styled letters become
 * ASCII), ideographic full stops read as dots, and the defanged forms [.] (.)
 * {.} [dot] (dot) and hxxp read as . and http. Then any of these is a link:
 * - a scheme: `https://`, `ftp://`, any `name://`;
 * - `www.`;
 * - an IPv4 address: 192.168.1.10;
 * - a domain: one or more labels and a dot, then a top-level label of 2 to 24
 *   letters in one case (`evil.dev`, `bit.ly`, `EVIL.COM`, `t.me`), or a
 *   punycode label (`xn--...`). A word like `Thanks.See` (mixed-case ending)
 *   is not read as a domain.
 */
const SCHEME = /\b[a-z][a-z0-9+.-]*:\/\/\S/iu;
const WWW = /\bwww\./iu;
const IPV4 = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.]*\d)/u;
const DOMAIN =
  /(?<![\p{L}\p{N}_-])(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+(\p{L}{2,24}|xn--[a-z0-9-]{1,59})(?![\p{L}\p{N}_-])/giu;

function foldForLinks(text: string): string {
  return withoutHidden(text)
    .normalize('NFKC')
    .replace(/[\u{3002}\u{FF0E}\u{FF61}]/gu, '.')
    .replace(/\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)/giu, '.')
    .replace(/\bhxxp/giu, 'http');
}

function hasDomain(text: string): boolean {
  for (const match of text.matchAll(DOMAIN)) {
    const top = match[1] ?? '';
    if (top === top.toLowerCase() || top === top.toUpperCase()) return true;
  }
  return false;
}

function hasLink(text: string): boolean {
  const folded = foldForLinks(text);
  return SCHEME.test(folded) || WWW.test(folded) || IPV4.test(folded) || hasDomain(folded);
}

export interface HygieneFindings {
  /** A hidden character outside the allowed sequences. */
  hasInvisible: boolean;
  /** A word mixes Latin letters with letters from a script that has Latin look-alikes. */
  hasMixedScript: boolean;
  /** A word reads as Latin without being Latin: styled letters, or a whole word of look-alikes. */
  hasLookAlikeWord: boolean;
  /** Something reads as a link, a domain or an IP address. */
  hasUrl: boolean;
}

export function inspectText(text: string): HygieneFindings {
  const all = words(text);
  return {
    hasInvisible: classify(text).some(item => item.isHidden),
    hasMixedScript: all.some(word => LATIN.test(word) && ANY_LOOKALIKE_SCRIPT.test(word)),
    hasLookAlikeWord: all.some(hasStyledLetters) || hasWholeScriptLookalike(all),
    hasUrl: hasLink(text),
  };
}

export interface SafeSegment {
  text: string;
  isMarker: boolean;
}

/**
 * The text split so each hidden character renders as a visible marker such as
 * [U+202E]. Every other character is kept, in order; the markers replace only
 * the hidden ones. Running it on the joined output changes nothing more.
 */
export function revealHiddenCharacters(text: string): readonly SafeSegment[] {
  const segments: SafeSegment[] = [];
  let plain = '';
  for (const { character, isHidden } of classify(text)) {
    if (!isHidden) {
      plain += character;
      continue;
    }
    if (plain !== '') segments.push({ text: plain, isMarker: false });
    plain = '';
    const codePoint = character.codePointAt(0) ?? 0;
    segments.push({
      text: `[U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}]`,
      isMarker: true,
    });
  }
  if (plain !== '') segments.push({ text: plain, isMarker: false });
  return segments;
}
