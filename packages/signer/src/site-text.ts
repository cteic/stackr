/**
 * Text a site chose (a memo, a contract argument, a typed-data string) is
 * shown inside a description the wallet wrote. A line break or a hidden
 * character in it could pose as a line of that description, so each one is
 * replaced with a visible code before the text is quoted.
 */

const UNSAFE_CHARACTER = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}]/gu;

const NAMED_ESCAPES: ReadonlyMap<string, string> = new Map([
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t'],
]);

function escapeCharacter(character: string): string {
  const named = NAMED_ESCAPES.get(character);
  if (named !== undefined) return named;
  const codePoint = character.codePointAt(0) ?? 0;
  return `\\u{${codePoint.toString(16).toUpperCase().padStart(4, '0')}}`;
}

/** The text on one line, with control, format and line-break characters shown as codes. */
export function escapeSiteText(text: string): string {
  return text.replace(UNSAFE_CHARACTER, escapeCharacter);
}

const LINE_BREAK = /\r\n|\r|\n/;

/**
 * Source code a site supplied, one quoted line per source line. Every line
 * starts with `| `, so none can pose as a line the wallet wrote.
 */
export function quoteSiteSource(source: string): string[] {
  return source.split(LINE_BREAK).map((line) => `| ${escapeSiteText(line)}`);
}
