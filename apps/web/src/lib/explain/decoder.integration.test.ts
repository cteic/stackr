// @vitest-environment node
/**
 * Loads the REAL decoder built by scripts/build-explain-wasm.mjs, through the
 * same loader and manifest checks the page uses, and decodes spec vectors end
 * to end. The build output is gitignored and CI cannot build it, so the suite
 * skips with a message when the files are absent.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { examples } from '@stackr/features/explain';
import { assertIntegrity, isWasmManifest, loadGoWasm, type GoWasmModule } from '@/lib/go-wasm';
import { runExplain } from './explain-call';

const outDir = join(import.meta.dirname, '..', '..', '..', 'public', 'wasm', 'explain');
const manifestPath = join(outDir, 'go-wasm.json');
const present = existsSync(manifestPath);

if (!present) {
  console.warn(
    `Skipping the explain decoder integration test: ${manifestPath} is missing. ` +
      'Build it with EXPLAIN_DECODER_DIR=<decoder dir> pnpm wasm:explain.',
  );
}

function example(id: string): string {
  const found = examples.find(item => item.id === id);
  if (found === undefined) throw new Error(`no example ${id}`);
  return found.value;
}

describe.skipIf(!present)('explain decoder WebAssembly (real build)', () => {
  let wasmModule: GoWasmModule;
  // A fixed clock: the decoder never reads one itself.
  const nowUnix = Math.floor(Date.UTC(2026, 11, 2) / 1000);

  beforeAll(async () => {
    const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (!isWasmManifest(manifest)) throw new Error('go-wasm.json is not a manifest');
    const wasmExec = new Uint8Array(readFileSync(join(outDir, manifest.wasmExec.name)));
    await assertIntegrity(wasmExec, manifest.wasmExec.integrity);
    // wasm_exec.js defines globalThis.Go when it runs.
    await import(/* @vite-ignore */ pathToFileURL(join(outDir, manifest.wasmExec.name)).href);
    wasmModule = await loadGoWasm({
      source: new Uint8Array(readFileSync(join(outDir, manifest.wasm.name))),
      namespace: 'stackrExplainTest',
      expectedGoVersion: manifest.goVersion,
      integrity: manifest.wasm.integrity,
      readyTimeoutMs: 60_000,
    });
    console.info(`explain decoder ready in Node in ${wasmModule.timing.totalMs.toFixed(0)} ms`);
  }, 120_000);

  afterAll(async () => {
    await wasmModule.close();
  });

  it('decodes the BOLT 11 coffee invoice into its headline', () => {
    const outcome = runExplain(wasmModule, {
      input: example('coffee'),
      network: 'mainnet',
      nowUnix,
    });
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok' || outcome.view.kind !== 'invoice') return;
    expect(outcome.view.headline).toBe(
      'Pay 250,000 sats to 03e715...d9ad for "1 cup coffee". Expired 1 Jun 2017.',
    );
    expect(outcome.view.amount).toEqual({ sats: '250,000 sats', btc: '0.0025 BTC' });
  });

  it('decodes the BIP 143 transaction and marks the output a user owns', () => {
    const outcome = runExplain(wasmModule, {
      input: example('segwit'),
      network: 'mainnet',
      nowUnix,
      owned: [{ address: '1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8', label: 'Cold storage' }],
    });
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok' || outcome.result.kind !== 'transaction') return;
    expect(outcome.result.transaction.txid).toBe(
      'ef48d9d0f595052e0f8cdcf825f7a5e50b6a388a81f206f3f4846e5ecd7a0c23',
    );
    if (outcome.view.kind !== 'transaction') return;
    expect(outcome.view.outputs.map(row => row.owner)).toEqual([undefined, 'Cold storage']);
  });

  it.each([
    ['', 'empty_input'],
    ['hello', 'unrecognised'],
    ['invalid', 'invalid_invoice'],
  ])('returns the stable code for %j', (input, code) => {
    const value = input === 'invalid' ? example('invalid') : input;
    expect(runExplain(wasmModule, { input: value, network: 'mainnet', nowUnix })).toMatchObject({
      status: 'error',
      code,
    });
  });
});
