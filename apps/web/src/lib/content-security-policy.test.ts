import {
  HYPERLIQUID_EXCHANGE_URL,
  HYPERLIQUID_INFO_URL,
  HYPERLIQUID_TESTNET_EXCHANGE_URL,
  SUI_GRAPHQL_URL,
} from '@stackr/services';
import { describe, expect, it } from 'vitest';

import nextConfig from '../../next.config';

async function connectSources(): Promise<string[]> {
  const rules = (await nextConfig.headers?.()) ?? [];
  const policy = rules
    .flatMap((rule) => rule.headers)
    .find((header) => header.key === 'Content-Security-Policy')?.value;
  return (
    policy
      ?.split('; ')
      .find((part) => part.startsWith('connect-src '))
      ?.split(' ') ?? []
  );
}

describe('Content-Security-Policy', () => {
  it('lets SUI reads reach the GraphQL endpoint and drops the retired JSON-RPC host', async () => {
    const sources = await connectSources();
    expect(sources).toContain(new URL(SUI_GRAPHQL_URL).origin);
    expect(sources).not.toContain('https://fullnode.mainnet.sui.io');
  });

  it.each([HYPERLIQUID_INFO_URL, HYPERLIQUID_EXCHANGE_URL, HYPERLIQUID_TESTNET_EXCHANGE_URL])(
    'lets the trade page reach %s',
    async (url) => {
      const rules = (await nextConfig.headers?.()) ?? [];
      const policy = rules
        .flatMap((rule) => rule.headers)
        .find((header) => header.key === 'Content-Security-Policy')?.value;
      const connectSrc = policy?.split('; ').find((part) => part.startsWith('connect-src '));
      expect(connectSrc?.split(' ')).toContain(new URL(url).origin);
    }
  );
});
