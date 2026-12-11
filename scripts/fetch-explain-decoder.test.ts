import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  filesToCopy,
  MANIFEST_NAME,
  parseManifest,
  sha384Integrity,
  verifyFiles,
} from './fetch-explain-decoder.mjs';

function fixture(wasm: string, wasmExec: string) {
  const dir = mkdtempSync(join(tmpdir(), 'explain-decoder-'));
  writeFileSync(join(dir, 'btc-hrt.wasm'), wasm);
  writeFileSync(join(dir, 'wasm_exec.js'), wasmExec);
  const manifest = {
    goVersion: 'go1.27.4',
    wasm: { name: 'btc-hrt.wasm', bytes: wasm.length, integrity: sha384Integrity(wasm) },
    wasmExec: {
      name: 'wasm_exec.js',
      bytes: wasmExec.length,
      integrity: sha384Integrity(wasmExec),
    },
  };
  return { dir, manifest };
}

describe('parseManifest', () => {
  it('accepts a go-wasm-build manifest', () => {
    const { manifest } = fixture('module', 'glue');
    expect(parseManifest(JSON.stringify(manifest)).goVersion).toBe('go1.27.4');
  });

  it('refuses a file name that is a path, so a manifest cannot copy from outside wasm/', () => {
    const { manifest } = fixture('module', 'glue');
    const escaped = { ...manifest, wasm: { ...manifest.wasm, name: '../../etc/passwd' } };
    expect(() => parseManifest(JSON.stringify(escaped))).toThrow(MANIFEST_NAME);
  });

  it('refuses a digest that is not sha384', () => {
    const { manifest } = fixture('module', 'glue');
    const weak = { ...manifest, wasmExec: { ...manifest.wasmExec, integrity: 'sha1-abc' } };
    expect(() => parseManifest(JSON.stringify(weak))).toThrow(MANIFEST_NAME);
  });
});

describe('verifyFiles', () => {
  it('passes when both files match their digests', () => {
    const { dir, manifest } = fixture('module', 'glue');
    expect(() => verifyFiles(dir, manifest)).not.toThrow();
  });

  it('fails when the module was changed after the manifest was written', () => {
    const { dir, manifest } = fixture('module', 'glue');
    writeFileSync(join(dir, 'btc-hrt.wasm'), 'tampered');
    expect(() => verifyFiles(dir, manifest)).toThrow('btc-hrt.wasm does not match');
  });
});

describe('filesToCopy', () => {
  it('copies the licences with the module, as the package licence requires', () => {
    const { manifest } = fixture('module', 'glue');
    expect(filesToCopy(manifest)).toEqual([
      'btc-hrt.wasm',
      'wasm_exec.js',
      MANIFEST_NAME,
      'THIRD_PARTY_LICENSES.txt',
    ]);
  });
});
