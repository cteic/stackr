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
  hiddenCount: number;
  hasBidiControl: boolean;
  truncated: boolean;
  plain: string;
  findings: Omit<HygieneFindings, 'hasInvisible'>;
}

export interface TextSafetyOptions {
  maxLength?: number;
}

export interface TextSafety {
  inspect: (text: string, options?: TextSafetyOptions) => SafeText;
}

const DEFAULT_MAX_LENGTH = 640;

const BIDI = /^[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]$/u;
const LINE_BREAK = /^[\n\v\f\r\u0085\p{Zl}\p{Zp}]$/u;
const CONTROL = /^\p{Cc}$/u;
const FORMAT = /^\p{Cf}$/u;
const INVISIBLE = /^[\p{Default_Ignorable_Code_Point}\u2800]$/u;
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

export function formatCodePoint(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`;
}

function marker(part: Extract<SafeTextPart, { kind: 'hidden' }>): string {
  return `[${part.codePoint} ${part.name}]`;
}

function truncate(text: string, maxLength: number): { kept: string; truncated: boolean } {
  if (!Number.isInteger(maxLength) || maxLength < 0) {
    throw new RangeError(`maxLength must be a whole number of 0 or more, not ${maxLength}.`);
  }
  let kept = '';
  let count = 0;
  for (const character of text) {
    if (count === maxLength) return { kept, truncated: true };
    kept += character;
    count += 1;
  }
  return { kept, truncated: false };
}

function markerCodePoint(marker: string): number {
  return Number.parseInt(marker.slice(3, -1), 16);
}

export function revealHiddenCharacters(text: string, options: TextSafetyOptions = {}): SafeText {
  const { kept, truncated } = truncate(text, options.maxLength ?? DEFAULT_MAX_LENGTH);
  const parts: SafeTextPart[] = revealSegments(kept).map((segment) => {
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
  const hidden = parts.filter((part) => part.kind === 'hidden');
  const { hasMixedScript, hasLookAlikeWord, hasUrl } = inspectText(kept);
  const plain =
    parts.map((part) => (part.kind === 'text' ? part.text : marker(part))).join('') +
    (truncated ? '…' : '');
  return {
    parts,
    hiddenCount: hidden.length,
    hasBidiControl: hidden.some((part) => part.kind === 'hidden' && part.hiddenKind === 'bidi'),
    truncated,
    plain,
    findings: { hasMixedScript, hasLookAlikeWord, hasUrl },
  };
}

export const textSafety: TextSafety = { inspect: revealHiddenCharacters };
