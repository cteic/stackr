# 0023: Explain decodes in the browser; the MCP tool waits for a server decoder

- **Status:** Proposed
- **Date:** 2026-12-08

## Context

`/labs/explain` decodes a BOLT 11 invoice or a raw Bitcoin transaction with a
Go WebAssembly module from the unpublished `@cteic/btc-hrt` package. The
module is 10,759,793 bytes raw, 3,221,770 gzip and 2,499,056 brotli.

The MCP endpoint (`/mcp`) could offer the same decode as an
`explain_bitcoin` tool. That needs the decoder in the server runtime: Next.js
on Cloudflare Workers through OpenNext. Cloudflare documents these limits
(checked 2026-12-08):

| Limit           | Value                                                                                                             | Source                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Worker size     | 64 MiB uncompressed, Free and Paid. Only the uncompressed size counts                                             | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)                         |
| Startup         | Global scope must parse and run within 1 second                                                                   | Workers limits                                                                                       |
| Memory          | 128 MB per isolate, including WebAssembly allocations                                                             | Workers limits                                                                                       |
| CPU per request | 10 ms on Free, up to 5 minutes on Paid (30 s default)                                                             | Workers limits                                                                                       |
| Runtime compile | `WebAssembly.compile`, `compileStreaming`, `instantiate` with a buffer and `instantiateStreaming` are not allowed | [Web standards](https://developers.cloudflare.com/workers/runtime-apis/web-standards/)               |
| Bundled modules | Wrangler bundles any module ending in `.wasm` so it is available at runtime                                       | [Wasm in JavaScript](https://developers.cloudflare.com/workers/runtime-apis/webassembly/javascript/) |
| Static asset    | 25 MiB per file                                                                                                   | Workers limits                                                                                       |

The OpenNext Cloudflare page still says 3 MiB (Free) and 10 MiB (Paid)
compressed. Cloudflare's own limits page is newer and is the one followed
here.

So the decoder fits the size limit, but it cannot be fetched from a static
asset and compiled per request. It must be imported as a bundled `.wasm`
module at build time.

## Decision

The browser runs the decoder. The page loads it after mount, from
`/wasm/btc-hrt/`, once per tab, and says the decoder is unavailable when the
files are absent.

`explain_bitcoin` is built and tested, but advertised only when
`getServerDecoder()` in `apps/web/src/lib/mcp/server-decoder.ts` returns a
decoder. Today it returns none, so `tools/list` and `tools/call` behave as
before.

## Consequences

- No route changes its bundle, and the Worker does not grow.
- CI and production show "decoder unavailable" until the package is
  published and its files are copied into `public/` at build time.
- The MCP tool's contract is fixed now: a headline without the payee's
  description, structured fields, and third-party text only as labelled
  `untrusted_text` values.

To enable the tool:

1. Publish `@cteic/btc-hrt`, and make its files available to the build.
2. Import `btc-hrt.wasm` as a module in a server-only file, and give
   `wasm_exec.js` a server entry. Both are unverified under OpenNext's
   bundler.
3. Measure the Worker's startup with the module instantiated lazily, on the
   first `explain_bitcoin` call rather than in global scope, to stay inside
   the 1 second startup limit.
4. Measure memory after a decode. The Go runtime keeps its heap until it is
   shut down, and the isolate's 128 MB also holds the Next.js server.
5. Return the decoder from `getServerDecoder()` and run the route tests.

## Notes

- The MCP request body limit is 8,192 bytes, so the tool caps its input at
  7,000 characters: about a 3,500-byte transaction.
