/**
 * Loads the REAL decoder from apps/web/public/wasm/btc-hrt through the same
 * decoder factory the page uses, with a fetch that reads the files from disk,
 * and decodes the examples end to end. The files are gitignored and CI does
 * not have them, so the suite skips with a message when they are absent:
 * `pnpm explain:decoder <tarball>` installs them.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Decoder, LoadedDecoder } from '@cteic/btc-hrt';
import { examples } from '@stackr/features/explain';
import { createExplainDecoder } from './decoder';
import { runExplain } from './explain-call';

const publicDir = join(import.meta.dirname, '..', '..', '..', 'public');
const decoderDir = join(publicDir, 'wasm', 'btc-hrt');
const present = existsSync(join(decoderDir, 'go-wasm.json'));

if (!present) {
  console.warn(`Skipping the real decoder test: ${decoderDir} is missing.`);
}

const TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.js': 'text/javascript',
};

/** Serves the page's own /wasm/ URLs from disk, as the dev server would. */
const diskFetch: typeof fetch = input => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const path = join(publicDir, url.pathname);
  if (!existsSync(path)) return Promise.resolve(new Response('', { status: 404 }));
  const type = TYPES[path.slice(path.lastIndexOf('.'))] ?? 'application/octet-stream';
  return Promise.resolve(
    new Response(readFileSync(path), { status: 200, headers: { 'Content-Type': type } }),
  );
};

function example(id: string): string {
  const found = examples.find(item => item.id === id);
  if (found === undefined) throw new Error(`no example ${id}`);
  return found.value;
}

describe.skipIf(!present)('the Explain decoder (real WebAssembly)', () => {
  let decoder: Decoder;
  let loaded: LoadedDecoder;
  const nowMs = Date.UTC(2026, 11, 8);

  beforeAll(async () => {
    // A browser loads wasm_exec.js with a script tag; here it runs as a module
    // and defines globalThis.Go, which the loader then finds already present.
    await import(/* @vite-ignore */ pathToFileURL(join(decoderDir, 'wasm_exec.js')).href);
    decoder = createExplainDecoder(diskFetch);
    loaded = await decoder.load();
  }, 120_000);

  afterAll(async () => {
    await decoder.close();
  });

  it('decodes the BOLT 11 coffee invoice into its headline', () => {
    const outcome = runExplain(loaded, {
      input: example('coffee'),
      network: 'mainnet',
      nowMs,
      owned: [],
    });

    expect(outcome.status === 'ok' && outcome.view.announcement).toBe(
      'Pay 250,000 sats to 03e715...d9ad for “1 cup coffee”. Expired 1 Jun 2017.',
    );
  });

  it('marks an output that pays one of the user’s addresses', () => {
    const outcome = runExplain(loaded, {
      input: example('segwit'),
      network: 'mainnet',
      nowMs,
      owned: [{ address: '1Fyxts6r24DpEieygQiNnWxUdb18ANa5p7', label: 'Cold storage' }],
    });

    if (outcome.status !== 'ok' || outcome.view.kind !== 'transaction') {
      throw new Error('expected a decoded transaction');
    }
    expect(outcome.view.outputs[0]?.owner).toBe('Cold storage');
  });

  it('returns the decoder’s own error for an invalid invoice', () => {
    const outcome = runExplain(loaded, {
      input: example('invalid'),
      network: 'mainnet',
      nowMs,
      owned: [],
    });

    expect(outcome).toMatchObject({ status: 'error', code: 'invalid_invoice' });
  });
});
