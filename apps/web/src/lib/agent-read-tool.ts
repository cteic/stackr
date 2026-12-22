import { ChainSchema, CurrencySchema } from '@stackr/models';

/**
 * A client-safe description of the read tool the `/mcp` endpoint serves.
 *
 * The tool itself lives in `lib/mcp/tools.ts`, which is server code and must
 * not be imported into a page. This file repeats only its public contract as
 * plain data, and `agent-read-tool.test.ts` compares it with the real
 * descriptor so the two cannot drift apart unnoticed.
 */
export interface ReadToolArgument {
  name: string;
  required: boolean;
  description: string;
}

export const READ_TOOL = {
  name: 'get_wallet_summary',
  endpoint: '/mcp',
  chains: [...ChainSchema.options],
  currencies: [...CurrencySchema.options],
  arguments: [
    {
      name: 'chain',
      required: true,
      description: `Which chain the address is on: ${ChainSchema.options.join(', ')}.`,
    },
    {
      name: 'address',
      required: true,
      description: 'One public receiving address. Never a private key or a seed phrase.',
    },
    {
      name: 'currency',
      required: false,
      description: 'The fiat currency to value the balance in. Defaults to usd.',
    },
  ] satisfies ReadToolArgument[],
};

/**
 * The shape of one call, with a placeholder where the address goes. It is
 * shown on the page as text. Nothing in the app sends it.
 */
export function sampleReadRequest(): string {
  return JSON.stringify(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: READ_TOOL.name,
        arguments: { chain: 'btc', address: '<one public BTC address>', currency: 'eur' },
      },
    },
    null,
    2
  );
}
