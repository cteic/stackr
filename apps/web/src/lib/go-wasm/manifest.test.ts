import { describe, expect, it } from 'vitest';

import { loadManifest } from './browser';
import { GoIntegrityError, GoWasmError } from './errors';
import { assertIntegrity, integrityOf, isWasmManifest, type WasmManifest } from './manifest';

const ABC = new TextEncoder().encode('abc');
// Published test vectors for "abc": FIPS 180-2 SHA-256 and SHA-384, in base64.
const ABC_SHA256 = 'sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=';
const ABC_SHA384 = 'sha384-ywB1P0WjXou1oD1pmsZQBycsMqsO3tFjGotgWkP/W+2AhgcroefMI1i67KE0yCWn';

const manifest: WasmManifest = {
  goVersion: 'go1.27.4',
  wasm: { name: 'app.wasm', bytes: 3, integrity: ABC_SHA384 },
  wasmExec: { name: 'wasm_exec.js', bytes: 3, integrity: ABC_SHA256 },
};

describe('integrity', () => {
  it.each([
    { algorithm: 'sha256', want: ABC_SHA256 },
    { algorithm: 'sha384', want: ABC_SHA384 },
  ] as const)('integrityOf(abc, $algorithm) matches the published digest', async test => {
    expect(await integrityOf(ABC, test.algorithm)).toBe(test.want);
  });

  it('defaults to sha384', async () => {
    expect(await integrityOf(ABC)).toBe(ABC_SHA384);
  });

  it.each([
    { name: 'a matching sha256', integrity: ABC_SHA256, wantError: undefined },
    { name: 'a matching sha384', integrity: ABC_SHA384, wantError: undefined },
    {
      name: 'another digest',
      integrity: ABC_SHA256.replace('u', 'v'),
      wantError: GoIntegrityError,
    },
    { name: 'md5', integrity: 'md5-kAFQmDzST7DWlj99KOF/cg==', wantError: GoIntegrityError },
    { name: 'no algorithm', integrity: 'ungWv48Bz', wantError: GoIntegrityError },
  ])('assertIntegrity with $name', async ({ integrity, wantError }) => {
    const check = assertIntegrity(ABC, integrity);
    if (wantError === undefined) await expect(check).resolves.toBeUndefined();
    else await expect(check).rejects.toBeInstanceOf(wantError);
  });
});

describe('isWasmManifest', () => {
  it.each([
    { name: 'a full manifest', value: manifest, want: true },
    { name: 'no goVersion', value: { ...manifest, goVersion: undefined }, want: false },
    { name: 'no wasm_exec.js', value: { ...manifest, wasmExec: undefined }, want: false },
    {
      name: 'a fractional size',
      value: { ...manifest, wasm: { ...manifest.wasm, bytes: 1.5 } },
      want: false,
    },
    {
      name: 'an unsupported digest',
      value: { ...manifest, wasm: { ...manifest.wasm, integrity: 'md5-x' } },
      want: false,
    },
    { name: 'an array', value: [manifest], want: false },
  ])('$name: $want', ({ value, want }) => {
    expect(isWasmManifest(value)).toBe(want);
  });
});

describe('loadManifest', () => {
  function serve(status: number, body: unknown): typeof fetch {
    return () => Promise.resolve(Response.json(body, { status }));
  }

  it('returns a valid manifest', async () => {
    await expect(loadManifest('/wasm/go-wasm.json', serve(200, manifest))).resolves.toEqual(
      manifest,
    );
  });

  it.each([
    { name: 'an HTTP error', status: 404, body: {}, want: /HTTP 404/ },
    { name: 'the wrong shape', status: 200, body: { goVersion: 1 }, want: /not a go-wasm-build/ },
  ])('rejects $name', async ({ status, body, want }) => {
    const load = loadManifest('/wasm/go-wasm.json', serve(status, body));
    await expect(load).rejects.toBeInstanceOf(GoWasmError);
    await expect(load).rejects.toThrow(want);
  });
});
