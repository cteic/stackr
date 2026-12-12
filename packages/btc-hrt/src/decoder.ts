import { isSafeInteger, type GoWasmModule, type LoadTiming } from '@cteic/go-wasm';

import { BtcHrtError, toCallError, toLoadError } from './errors.ts';
import { isExplainResult, isNetwork, type ExplainResult, type Network } from './result.ts';

export const DEFAULT_NAMESPACE = 'btcHrt';

export interface ExplainOptions {
  nowUnix: number;
  network?: Network | undefined;
}

export interface LoadedDecoder {
  readonly goVersion: string;
  readonly timing: LoadTiming;
  explain: (input: string, options: ExplainOptions) => ExplainResult;
}

export interface Decoder {
  explain: (input: string, options: ExplainOptions) => Promise<ExplainResult>;
  load: () => Promise<LoadedDecoder>;
  close: () => Promise<void>;
}

export type OpenModule = () => Promise<GoWasmModule>;

export function unixSeconds(milliseconds: number): number {
  return Math.floor(milliseconds / 1000);
}

function goOptions(options: ExplainOptions): Record<string, unknown> {
  if (!isSafeInteger(options.nowUnix)) {
    throw new BtcHrtError(
      'bad_argument',
      `options.nowUnix must be a whole number of seconds, got ${String(options.nowUnix)}`
    );
  }
  if (options.network === undefined) return { nowUnix: options.nowUnix };
  if (!isNetwork(options.network)) {
    throw new BtcHrtError(
      'unknown_network',
      `unknown network ${JSON.stringify(options.network)}: want mainnet, testnet, signet or regtest`
    );
  }
  return { nowUnix: options.nowUnix, network: options.network };
}

function loaded(module: GoWasmModule): LoadedDecoder {
  return {
    goVersion: module.goVersion,
    timing: module.timing,
    explain(input, options) {
      if (typeof input !== 'string') {
        throw new BtcHrtError('bad_argument', `input must be a string, got ${typeof input}`);
      }
      try {
        return module.call('explain', [input, goOptions(options)], isExplainResult);
      } catch (error) {
        throw toCallError(error);
      }
    },
  };
}

export function createDecoder(open: OpenModule): Decoder {
  let current: Promise<GoWasmModule> | undefined;

  function moduleOnce(): Promise<GoWasmModule> {
    if (current !== undefined) return current;
    const opening = open().catch((error: unknown) => {
      if (current === opening) current = undefined;
      throw toLoadError(error);
    });
    current = opening;
    return opening;
  }

  async function load(): Promise<LoadedDecoder> {
    return loaded(await moduleOnce());
  }

  return {
    load,
    async explain(input, options) {
      return (await load()).explain(input, options);
    },
    async close() {
      const closing = current;
      current = undefined;
      if (closing === undefined) return;
      try {
        await (await closing).close();
      } catch {
        return;
      }
    },
  };
}
