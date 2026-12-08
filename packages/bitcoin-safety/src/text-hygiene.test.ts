import { describe, expect, it } from 'vitest';

import { inspectText, revealHiddenCharacters } from './text-hygiene.js';

function markers(text: string): readonly string[] {
  return revealHiddenCharacters(text)
    .filter(segment => segment.isMarker)
    .map(segment => segment.text);
}

function visibleText(text: string): string {
  return revealHiddenCharacters(text)
    .filter(segment => !segment.isMarker)
    .map(segment => segment.text)
    .join('');
}

// Regression cases from the safety review (finding F6): each hidden character
// must be flagged, and must be shown as its own [U+...] marker.
describe('safety review: hidden characters', () => {
  it.each([
    ['tag characters', 'Coffee\u{E0050}\u{E0041}\u{E0059}', 3],
    ['variation selector after a letter', 'Coffee\u{FE0F}', 1],
    ['variation selector supplement', 'Coffee\u{E0100}', 1],
    ['line separator', 'Coffee\u{2028}Refund', 1],
    ['paragraph separator', 'Coffee\u{2029}Refund', 1],
    ['deprecated format characters', 'Co\u{206A}\u{206B}\u{206C}\u{206D}\u{206E}\u{206F}ffee', 6],
    ['C0 controls: NUL, ESC, CR, LF, TAB', 'Cof\u0000fee\u001B[2J\r\n\tx', 5],
    ['C1 controls', 'Cof\u0085fee\u009F', 2],
    ['interlinear annotation', 'Co\u{FFF9}ff\u{FFFA}ee\u{FFFB}', 3],
    ['Mongolian free variation selectors', 'Co\u{180B}\u{180C}\u{180D}\u{180F}ffee', 4],
    ['braille blank', 'Coffee\u{2800}\u{2800}\u{2800}', 3],
    ['musical formatting', 'Coffee\u{1D173}', 1],
    ['shorthand format controls', 'Coffee\u{1BCA0}', 1],
    ['Hangul filler', 'Co\u{3164}ffee', 1],
    ['right-to-left override', 'Pay \u{202E}ecila', 1],
    ['zero width space', 'zero\u{200B}width', 1],
  ])('F6: flags and marks %s', (_label, text, count) => {
    expect(inspectText(text).hasInvisible).toBe(true);
    expect(markers(text)).toHaveLength(count);
  });

  it('marks each hidden character with its code point', () => {
    expect(markers('a\u{E0041}b\u{2028}c')).toEqual(['[U+E0041]', '[U+2028]']);
  });

  it('keeps every visible character when it marks hidden ones', () => {
    expect(visibleText('Cof\u0000fee\u001B[2J')).toBe('Coffee[2J');
  });
});

describe('safety review: look-alike letters', () => {
  it.each([
    ['a whole word of Cyrillic look-alikes', '\u{430}\u{440}\u{440}\u{4CF}\u{435} support'],
    ['a word mixing Cyrillic and Latin', '\u{440}\u{430}\u{443}pal'],
    ['mathematical bold letters', '\u{1D429}\u{1D41A}\u{1D432}\u{1D429}\u{1D41A}\u{1D425} refund'],
    ['full-width Latin', '\u{FF50}\u{FF41}\u{FF59}\u{FF50}\u{FF41}\u{FF4C}'],
  ])('F6: flags %s', (_label, text) => {
    const found = inspectText(text);

    expect(found.hasMixedScript || found.hasLookAlikeWord).toBe(true);
  });
});

describe('safety review: links', () => {
  it.each([
    'claim at evil.dev/x',
    'bit.ly/abc',
    't.me/support',
    'refund: evil.cc',
    'http://1.2.3.4',
    'evil.co.uk',
    'EVIL.COM',
    'evil\u{3002}com',
    'evil[.]com',
    'evil(.)com',
    'wallet-support.finance',
    'see 192.168.1.10',
  ])('F6: flags %j as a link', text => {
    expect(inspectText(text).hasUrl).toBe(true);
  });
});

describe('ordinary text is not flagged', () => {
  it.each([
    ['an emoji with its presentation selector', 'Thanks \u{2764}\u{FE0F}'],
    ['a keycap emoji', 'Table \u{31}\u{FE0F}\u{20E3}'],
    ['an emoji joined sequence', 'Family \u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}'],
    ['a skin tone and joiner', 'Cook \u{1F469}\u{1F3FD}\u{200D}\u{1F373}'],
    ['the flag of England', 'Go \u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}'],
    [
      'a Persian word with a zero-width non-joiner',
      '\u{645}\u{6CC}\u{200C}\u{62E}\u{648}\u{627}\u{647}\u{645}',
    ],
    ['an ideographic variation sequence', '\u{845B}\u{E0100}\u{57CE}'],
    ['a no-break space', '10\u{A0}EUR'],
  ])('%s', (_label, text) => {
    expect(inspectText(text).hasInvisible).toBe(false);
    expect(markers(text)).toEqual([]);
  });

  it('flags a tag sequence that is not a recommended flag', () => {
    expect(markers('\u{1F3F4}\u{E0068}\u{E0069}\u{E007F}')).toHaveLength(3);
  });

  it('flags a second variation selector after an emoji (emoji smuggling)', () => {
    expect(markers('\u{1F600}\u{FE0F}\u{FE0F}\u{E0101}')).toHaveLength(2);
  });

  it('flags a joiner between Latin letters', () => {
    expect(markers('pay\u{200D}pal')).toEqual(['[U+200D]']);
  });

  it.each([
    [
      'Russian text',
      '\u{41E}\u{43F}\u{43B}\u{430}\u{442}\u{430} \u{437}\u{430} \u{43A}\u{43E}\u{444}\u{435}',
    ],
    [
      'Russian text with a word made of look-alikes',
      '\u{41E}\u{43F}\u{43B}\u{430}\u{442}\u{430} \u{441}\u{43E}\u{440}',
    ],
    [
      'Greek text',
      '\u{39A}\u{3B1}\u{3C6}\u{3AD}\u{3C2} \u{3B3}\u{3B9}\u{3B1} \u{3B4}\u{3CD}\u{3BF}',
    ],
    ['a measurement', '10 m\u{B2} of cable'],
  ])('%s has no look-alike words', (_label, text) => {
    expect(inspectText(text)).toMatchObject({ hasMixedScript: false, hasLookAlikeWord: false });
  });

  it.each([
    'Coffee for 2',
    'Invoice no. 5',
    'Version 1.2.3',
    'e.g. coffee',
    'Thanks.See you',
    '1.5 sats each',
    'U.S.A. trip',
  ])('%j has no link', text => {
    expect(inspectText(text).hasUrl).toBe(false);
  });
});
