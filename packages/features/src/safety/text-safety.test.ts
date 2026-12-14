import { describe, expect, it } from 'vitest';

import { classifyCharacter, revealHiddenCharacters, textSafety } from './text-safety.js';

function hiddenCodes(text: string): string[] {
  return revealHiddenCharacters(text).parts.flatMap((part) =>
    part.kind === 'hidden' ? [part.codePoint] : []
  );
}

describe('revealHiddenCharacters', () => {
  it('leaves ordinary text, accents and other scripts alone', () => {
    const safe = revealHiddenCharacters('1 cup coffee, café, 東京, مقهى');
    expect(safe.parts).toEqual([{ kind: 'text', text: '1 cup coffee, café, 東京, مقهى' }]);
    expect(safe.hiddenCount).toBe(0);
  });

  it('makes a right-to-left override visible and flags it', () => {
    const safe = revealHiddenCharacters('invoice\u202Efdp.exe');
    expect(safe.parts).toEqual([
      { kind: 'text', text: 'invoice' },
      {
        kind: 'hidden',
        codePoint: 'U+202E',
        name: 'right-to-left override',
        hiddenKind: 'bidi',
      },
      { kind: 'text', text: 'fdp.exe' },
    ]);
    expect(safe.hasBidiControl).toBe(true);
    expect(safe.plain).toBe('invoice[U+202E right-to-left override]fdp.exe');
  });

  it.each([
    ['isolates', '\u2066\u2067\u2068\u2069', ['U+2066', 'U+2067', 'U+2068', 'U+2069']],
    ['marks', '\u200E\u200F\u061C', ['U+200E', 'U+200F', 'U+061C']],
    [
      'zero width characters',
      '\u200B\u200C\u200D\u2060\uFEFF',
      ['U+200B', 'U+200C', 'U+200D', 'U+2060', 'U+FEFF'],
    ],
    ['C0 controls', '\u0000\u001B\r\n\t', ['U+0000', 'U+001B', 'U+000D', 'U+000A', 'U+0009']],
    ['C1 controls', '\u0085\u009B', ['U+0085', 'U+009B']],
    ['line and paragraph separators', '\u2028\u2029', ['U+2028', 'U+2029']],
    ['tag characters', '\u{E0041}\u{E007F}', ['U+E0041', 'U+E007F']],
    ['variation selectors', '\uFE00\uFE0F\u{E0100}', ['U+FE00', 'U+FE0F', 'U+E0100']],
    ['deprecated format characters', '\u206A\u206F', ['U+206A', 'U+206F']],
    ['interlinear annotations', '\uFFF9\uFFFB', ['U+FFF9', 'U+FFFB']],
    ['Mongolian selectors', '\u180B\u180D\u180F', ['U+180B', 'U+180D', 'U+180F']],
    ['blank-looking letters', '\u2800\u3164\u115F', ['U+2800', 'U+3164', 'U+115F']],
    [
      'musical and shorthand format characters',
      '\u{1D173}\u{1D17A}\u{1BCA0}',
      ['U+1D173', 'U+1D17A', 'U+1BCA0'],
    ],
    ['a soft hyphen', '\u00AD', ['U+00AD']],
    ['private use and unassigned code points', '\uE000\u0378', ['U+E000', 'U+0378']],
  ])('makes %s visible', (_label, text, expected) => {
    expect(hiddenCodes(`a${text}b`)).toEqual(expected);
  });

  it('marks a lone surrogate, which renders as a replacement box at best', () => {
    expect(classifyCharacter('\uD800')).toBe('surrogate');
  });

  it('keeps spaces, including no-break and wide ones, as the hygiene rules allow', () => {
    expect(hiddenCodes('a\u00A0b\u3000c')).toEqual([]);
  });

  it('allows an emoji variation selector and a joiner inside an emoji', () => {
    expect(hiddenCodes('\u2764\uFE0F \u{1F469}\u200D\u{1F4BB}')).toEqual([]);
  });

  it('reports links and look-alike letters alongside hidden characters', () => {
    expect(revealHiddenCharacters('visit evil[.]com').findings.hasUrl).toBe(true);
    expect(revealHiddenCharacters('\u0430\u0440\u0440\u04CF\u0435 support').findings).toMatchObject(
      {
        hasLookAlikeWord: true,
      }
    );
  });

  it('keeps an ordinary space', () => {
    expect(classifyCharacter(' ')).toBeUndefined();
  });

  it('cuts text at the limit and says so', () => {
    const safe = revealHiddenCharacters('abcdef', { maxLength: 3 });
    expect(safe.parts).toEqual([{ kind: 'text', text: 'abc' }]);
    expect(safe.truncated).toBe(true);
    expect(safe.plain).toBe('abc…');
  });

  it('counts the limit in code points, so an emoji is not split', () => {
    const safe = revealHiddenCharacters('😀😀😀', { maxLength: 2 });
    expect(safe.plain).toBe('😀😀…');
  });

  it.each([2.5, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses a limit of %s, so untrusted text is never left uncut',
    (maxLength) => {
      expect(() => revealHiddenCharacters('abcdef', { maxLength })).toThrow(RangeError);
    }
  );

  it('accepts a limit of 0 and keeps no text', () => {
    const safe = revealHiddenCharacters('abc', { maxLength: 0 });
    expect(safe.truncated).toBe(true);
    expect(safe.plain).toBe('…');
  });

  it('is the implementation behind textSafety', () => {
    expect(textSafety.inspect('a\u202Eb').hiddenCount).toBe(1);
  });
});
