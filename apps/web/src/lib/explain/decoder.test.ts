import { describe, expect, it, vi } from 'vitest';
import type { GoWasmModule, LoadGoWasmOptions, WasmManifest } from '@/lib/go-wasm';
import {
  DECODER_NAMESPACE,
  DecoderUnavailableError,
  MANIFEST_URL,
  fetchManifest,
  openDecoder,
  type DecoderDeps,
} from './decoder';

const MANIFEST: WasmManifest = {
  goVersion: 'go1.27.4',
  wasm: { name: 'explain.wasm', bytes: 10, integrity: 'sha384-wasmdigest' },
  wasmExec: { name: 'wasm_exec.js', bytes: 5, integrity: 'sha384-execdigest' },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fakeModule(): GoWasmModule {
  return {
    goVersion: 'go1.27.4',
    timing: { compileMs: 1, readyMs: 1, totalMs: 2 },
    call: () => {
      throw new Error('not used');
    },
    close: () => Promise.resolve(),
  };
}

function deps(manifestResponse: () => Promise<Response>): {
  deps: DecoderDeps;
  loadOptions: LoadGoWasmOptions[];
  scripts: [string, { integrity?: string } | undefined][];
  fetched: [string, RequestInit | undefined][];
} {
  const loadOptions: LoadGoWasmOptions[] = [];
  const scripts: [string, { integrity?: string } | undefined][] = [];
  const fetched: [string, RequestInit | undefined][] = [];
  return {
    loadOptions,
    scripts,
    fetched,
    deps: {
      fetch: (input, init) => {
        fetched.push([String(input), init]);
        return String(input) === MANIFEST_URL
          ? manifestResponse()
          : Promise.resolve(new Response(new Uint8Array([0, 97, 115, 109])));
      },
      loadScript: (url, options) => {
        scripts.push([url, options]);
        return Promise.resolve();
      },
      load: options => {
        loadOptions.push(options);
        return Promise.resolve(fakeModule());
      },
    },
  };
}

describe('fetchManifest', () => {
  it.each([
    ['a 404', () => Promise.resolve(new Response('missing', { status: 404 }))],
    ['a network failure', () => Promise.reject(new TypeError('offline'))],
    ['a body that is not JSON', () => Promise.resolve(new Response('<html>'))],
    ['a manifest without digests', () => Promise.resolve(jsonResponse({ goVersion: 'go1' }))],
  ])('reports the decoder unavailable on %s', async (_name, respond) => {
    await expect(fetchManifest(() => respond())).rejects.toBeInstanceOf(DecoderUnavailableError);
  });

  it('returns a manifest that passes the guard', async () => {
    await expect(fetchManifest(() => Promise.resolve(jsonResponse(MANIFEST)))).resolves.toEqual(
      MANIFEST,
    );
  });
});

describe('openDecoder', () => {
  it('loads wasm_exec.js and the module with the manifest digests and Go version', async () => {
    const fake = deps(() => Promise.resolve(jsonResponse(MANIFEST)));
    const decoder = await openDecoder(fake.deps);

    expect(decoder.manifest).toEqual(MANIFEST);
    expect(fake.scripts).toEqual([
      ['/wasm/explain/wasm_exec.js', { integrity: 'sha384-execdigest' }],
    ]);
    expect(fake.fetched).toContainEqual([
      '/wasm/explain/explain.wasm',
      { integrity: 'sha384-wasmdigest' },
    ]);
    expect(fake.loadOptions).toHaveLength(1);
    expect(fake.loadOptions[0]).toMatchObject({
      namespace: DECODER_NAMESPACE,
      expectedGoVersion: 'go1.27.4',
    });
  });

  it('loads nothing else when the manifest is missing', async () => {
    const fake = deps(() => Promise.resolve(new Response('missing', { status: 404 })));
    const load = vi.spyOn(fake.deps, 'load');

    await expect(openDecoder(fake.deps)).rejects.toBeInstanceOf(DecoderUnavailableError);
    expect(fake.scripts).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });
});
