import type { ServerDecoder } from './explain-tool';

/**
 * The decoder the MCP route can use on the server, if any. None ships today,
 * so `explain_bitcoin` is neither listed nor callable.
 *
 * Workers cannot compile WebAssembly from bytes at runtime, so the module
 * must be bundled into the Worker at build time, and CI does not have it
 * until @cteic/btc-hrt is published. docs/DECISIONS/0023 records the limits
 * and what enabling it would take. This function is the one place to change.
 */
export function getServerDecoder(): ServerDecoder | undefined {
  return undefined;
}
