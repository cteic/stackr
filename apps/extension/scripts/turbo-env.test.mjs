import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const buildScript = readFileSync(resolve(import.meta.dirname, 'build.mjs'), 'utf8');
const turbo = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../turbo.json'), 'utf8'));

describe('extension build under Turbo', () => {
  it('declares every variable the build script reads, so strict mode passes it through', () => {
    // A quoted `process.env.X` is an esbuild define key, not a read.
    const read = [...buildScript.matchAll(/(?<!['"])process\.env\.([A-Z][A-Z0-9_]*)/g)].map(
      (match) => match[1]
    );
    expect(read).toContain('STACKR_SOLANA_RPC_URL');
    const declared = turbo.tasks['@stackr/extension#build'].env ?? [];
    for (const name of read) expect(declared).toContain(name);
  });
});
