import {
  isRecord,
  loadGoWasm,
  loadManifest,
  loadWasmExecScript,
  type GoWasmModule,
} from '@cteic/go-wasm';

import { assetNames } from './assets.ts';
import { DEFAULT_NAMESPACE } from './decoder.ts';

export interface BrowserLoadOptions {
  baseUrl?: string | URL | undefined;
  namespace?: string | undefined;
  readyTimeoutMs?: number | undefined;
  fetch?: typeof fetch | undefined;
}

const DEFAULT_READY_TIMEOUT_MS = 30_000;

interface Located {
  manifest: URL;
  file: (name: string) => URL;
}

function resolveBase(baseUrl: string | URL): URL {
  if (baseUrl instanceof URL || URL.canParse(baseUrl)) return new URL(baseUrl);
  const page: unknown = Reflect.get(globalThis, 'location');
  const href: unknown = isRecord(page) ? page.href : undefined;
  if (typeof href !== 'string') {
    throw new Error(
      `baseUrl ${baseUrl} is relative, and there is no page URL to resolve it against.`
    );
  }
  return new URL(baseUrl, href);
}

function locate(baseUrl: string | URL | undefined): Located {
  if (baseUrl === undefined) {
    throw new Error('This copy has no bundled assets. Pass baseUrl.');
  }
  const base = resolveBase(baseUrl);
  return { manifest: new URL(assetNames.manifest, base), file: (name) => new URL(name, base) };
}

export async function openBrowserModule(options: BrowserLoadOptions = {}): Promise<GoWasmModule> {
  const fetchFile = options.fetch ?? ((input, init) => fetch(input, init));
  const located = locate(options.baseUrl);
  const manifest = await loadManifest(located.manifest, fetchFile);
  await loadWasmExecScript(String(located.file(manifest.wasmExec.name)), {
    integrity: manifest.wasmExec.integrity,
  });
  return loadGoWasm({
    source: fetchFile(located.file(manifest.wasm.name), { integrity: manifest.wasm.integrity }),
    namespace: options.namespace ?? DEFAULT_NAMESPACE,
    expectedGoVersion: manifest.goVersion,
    readyTimeoutMs: options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS,
  });
}
