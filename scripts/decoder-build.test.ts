import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('the cached web build', () => {
  it('restores public decoder assets and hashes the installer and its pinned archive', () => {
    const config: unknown = JSON.parse(
      readFileSync(new URL('../turbo.json', import.meta.url), 'utf8')
    );
    expect(config).toMatchObject({
      tasks: {
        '@stackr/web#build': {
          dependsOn: ['^build'],
          outputs: expect.arrayContaining([
            '.next/**',
            '!.next/cache/**',
            'public/wasm/btc-hrt/**',
          ]),
          inputs: expect.arrayContaining([
            '$TURBO_DEFAULT$',
            '$TURBO_ROOT$/scripts/fetch-explain-decoder.mjs',
            '$TURBO_ROOT$/packages/btc-hrt/decoder.tgz',
          ]),
        },
      },
    });
  });
});
