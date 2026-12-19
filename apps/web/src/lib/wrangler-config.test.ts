import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function parseWranglerJsonc(raw: string): unknown {
  const withoutComments = raw.replace(/^\s*\/\/.*$/gm, '');
  const withoutTrailingCommas = withoutComments.replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(withoutTrailingCommas);
}

describe('apps/web/wrangler.jsonc', () => {
  it('disables esbuild keep_names so serialized inline scripts do not call __name', () => {
    const configPath = resolve(import.meta.dirname, '../../wrangler.jsonc');
    const parsed = parseWranglerJsonc(readFileSync(configPath, 'utf8'));

    expect(typeof parsed).toBe('object');
    expect(parsed).not.toBeNull();
    if (typeof parsed !== 'object' || parsed === null || !('keep_names' in parsed)) {
      throw new Error('Expected keep_names to be configured in wrangler.jsonc');
    }

    expect(parsed.keep_names).toBe(false);
  });
});
