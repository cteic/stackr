import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createManifest, integrityOf } from './build-explain-wasm.mjs';

describe('build-explain-wasm manifest', () => {
  it('writes a sha384 Subresource Integrity digest', () => {
    const bytes = Buffer.from('abc');
    const expected = createHash('sha384').update(bytes).digest('base64');
    expect(integrityOf(bytes)).toBe(`sha384-${expected}`);
  });

  it('records the Go version and each file with its size and digest', () => {
    const manifest = createManifest('go1.27.4', Buffer.from([0, 97, 115, 109]), Buffer.from('js'));
    expect(manifest).toEqual({
      goVersion: 'go1.27.4',
      wasm: {
        name: 'explain.wasm',
        bytes: 4,
        integrity: integrityOf(Buffer.from([0, 97, 115, 109])),
      },
      wasmExec: { name: 'wasm_exec.js', bytes: 2, integrity: integrityOf(Buffer.from('js')) },
    });
  });
});
