/**
 * Makes untrusted text safe to show: an invoice description, OP_RETURN text,
 * anything a stranger wrote. Every character a reader cannot see, or that can
 * reorder or hide the text around it, becomes a visible, labelled part, and
 * the result counts them so the UI can flag the text.
 *
 * The output is data, never markup: a renderer shows `text` parts as plain
 * text and `hidden` parts as a visible marker. Nothing here is interpreted.
 *
 * Which characters count as hidden, and which sequences are allowed (an
 * emoji's variation selector, a joiner inside an emoji or in a script that
 * needs one), comes from @cteic/bitcoin-safety's text hygiene. This file adds
 * names and kinds for the markers and the length limit. `TextSafety` is the
 * seam: the published package replaces the vendored copy with no change here.
 */
import {
  inspectText,
  revealHiddenCharacters as revealSegments,
  type HygieneFindings,
} from '@cteic/bitcoin-safety/text-hygiene';

export type HiddenKind =
  | 'bidi'
  | 'line-break'
  | 'control'
  | 'format'
  | 'invisible'
  | 'space'
  | 'private-use'
  | 'unassigned'
  | 'surrogate';

export type SafeTextPart =
  | { kind: 'text'; text: string }
  | { kind: 'hidden'; codePoint: string; name: string; hiddenKind: HiddenKind };

export interface SafeText {
  parts: SafeTextPart[];
  /** How many characters were made visible. */
  hiddenCount: number;
  /** True when the text holds a bidirectional control, which can reorder what a reader sees. */
  hasBidiControl: boolean;
  /** True when the text was longer than the limit and was cut. */
  truncated: boolean;
  /** The visible text with every hidden character replaced by its marker, for a live region or a log. */
  plain: string;
  /** Look-alike letters, mixed scripts and links, from the text hygiene check. */
  findings: Omit<HygieneFindings, 'hasInvisible'>;
}

export interface TextSafetyOptions {
  /** Characters to keep, counted in code points. Default 640, above BOLT 11's 639-byte description. */
  maxLength?: number;
}

export interface TextSafety {
  inspect: (text: string, options?: TextSafetyOptions) => SafeText;
}

const DEFAULT_MAX_LENGTH = 640;

/** Unicode's bidirectional formatting characters: embeddings, overrides, isolates and marks. */
const BIDI = /^[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]$/u;
const LINE_BREAK = /^[\n\v\f\r\u0085\p{Zl}\p{Zp}]$/u;
const CONTROL = /^\p{Cc}$/u;
const FORMAT = /^\p{Cf}$/u;
/** Default ignorables render as nothing. U+2800 (braille blank) renders as an empty cell. */
const INVISIBLE = /^[\p{Default_Ignorable_Code_Point}\u2800]$/u;
/** Any space other than U+0020: a no-break or wide space can pass for an ordinary one. */
const SPACE = /^\p{Zs}$/u;
const PRIVATE_USE = /^\p{Co}$/u;
const UNASSIGNED = /^\p{Cn}$/u;
const SURROGATE = /^\p{Cs}$/u;

const NAMES: Readonly<Record<number, string>> = {
  0x09: 'tab',
  0x0a: 'line feed',
  0x0d: 'carriage return',
  0x1b: 'escape',
  0x00: 'null',
  0xa0: 'no-break space',
  0xad: 'soft hyphen',
  0x061c: 'Arabic letter mark',
  0x200b: 'zero width space',
  0x200c: 'zero width non-joiner',
  0x200d: 'zero width joiner',
  0x200e: 'left-to-right mark',
  0x200f: 'right-to-left mark',
  0x2028: 'line separator',
  0x2029: 'paragraph separator',
  0x202a: 'left-to-right embedding',
  0x202b: 'right-to-left embedding',
  0x202c: 'pop directional formatting',
  0x202d: 'left-to-right override',
  0x202e: 'right-to-left override',
  0x2060: 'word joiner',
  0x2066: 'left-to-right isolate',
  0x2067: 'right-to-left isolate',
  0x2068: 'first strong isolate',
  0x2069: 'pop directional isolate',
  0xfeff: 'zero width no-break space',
};

const KIND_NAMES: Readonly<Record<HiddenKind, string>> = {
  bidi: 'direction control',
  'line-break': 'line break',
  control: 'control character',
  format: 'invisible formatting character',
  invisible: 'invisible character',
  space: 'unusual space',
  'private-use': 'private-use character',
  unassigned: 'unassigned character',
  surrogate: 'broken character',
};

/** What kind of hidden character this is, or undefined for an ordinary visible one. */
export function classifyCharacter(character: string): HiddenKind | undefined {
  if (character === ' ') return undefined;
  if (BIDI.test(character)) return 'bidi';
  if (LINE_BREAK.test(character)) return 'line-break';
  if (CONTROL.test(character)) return 'control';
  if (FORMAT.test(character)) return 'format';
  if (INVISIBLE.test(character)) return 'invisible';
  if (SPACE.test(character)) return 'space';
  if (PRIVATE_USE.test(character)) return 'private-use';
  if (UNASSIGNED.test(character)) return 'unassigned';
  if (SURROGATE.test(character)) return 'surrogate';
  return undefined;
}

/** "U+202E", the form a reader can search for. */
export function formatCodePoint(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

function marker(part: Extract<SafeTextPart, { kind: 'hidden' }>): string {
  return `[${part.codePoint} ${part.name}]`;
}

function truncate(text: string, maxLength: number): { kept: string; truncated: boolean } {
  let kept = '';
  let count = 0;
  for (const character of text) {
    if (count === maxLength) return { kept, truncated: true };
    kept += character;
    count += 1;
  }
  return { kept, truncated: false };
}

/** The code point a marker such as "[U+202E]" stands for. */
function markerCodePoint(marker: string): number {
  return Number.parseInt(marker.slice(3, -1), 16);
}

/** Splits text into visible runs and labelled hidden characters. */
export function revealHiddenCharacters(text: string, options: TextSafetyOptions = {}): SafeText {
  const { kept, truncated } = truncate(text, options.maxLength ?? DEFAULT_MAX_LENGTH);
  const parts: SafeTextPart[] = revealSegments(kept).map(segment => {
    if (!segment.isMarker) return { kind: 'text', text: segment.text };
    const codePoint = markerCodePoint(segment.text);
    const hiddenKind = classifyCharacter(String.fromCodePoint(codePoint)) ?? 'invisible';
    return {
      kind: 'hidden',
      codePoint: formatCodePoint(codePoint),
      name: NAMES[codePoint] ?? KIND_NAMES[hiddenKind],
      hiddenKind,
    };
  });
  const hidden = parts.filter(part => part.kind === 'hidden');
  const { hasMixedScript, hasLookAlikeWord, hasUrl } = inspectText(kept);
  const plain =
    parts.map(part => (part.kind === 'text' ? part.text : marker(part))).join('') +
    (truncated ? '…' : '');
  return {
    parts,
    hiddenCount: hidden.length,
    hasBidiControl: hidden.some(part => part.kind === 'hidden' && part.hiddenKind === 'bidi'),
    truncated,
    plain,
    findings: { hasMixedScript, hasLookAlikeWord, hasUrl },
  };
}

/** The checker in use. Replace this one line to adopt a stricter implementation. */
export const textSafety: TextSafety = { inspect: revealHiddenCharacters };
