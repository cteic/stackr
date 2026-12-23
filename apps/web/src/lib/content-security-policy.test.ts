import { readFileSync } from 'node:fs';
import path from 'node:path';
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

  it('lets ETH activity reach the keyless Blockscout fallback that packages/services calls', async () => {
    const servicesSource = readFileSync(
      path.resolve(__dirname, '../../../../packages/services/src/transactions.ts'),
      'utf8'
    );
    const blockscoutUrl = /BLOCKSCOUT_ETH_API = '([^']+)'/.exec(servicesSource)?.[1];
    expect(blockscoutUrl).toBeDefined();
    const sources = await connectSources();
    expect(sources).toContain(new URL(blockscoutUrl ?? '').origin);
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

  it('frames the Swapped checkout from its live and sandbox hosts only', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const policy = rules
      .flatMap((rule) => rule.headers)
      .find((header) => header.key === 'Content-Security-Policy')?.value;
    const frameSrc = policy?.split('; ').find((part) => part.startsWith('frame-src '));
    expect(frameSrc?.split(' ')).toContain('https://widget.swapped.com');
    expect(frameSrc?.split(' ')).toContain('https://sandbox.swapped.com');
    expect(frameSrc?.split(' ')).not.toContain('https:');
  });

  it('opens the camera to Swapped on /buy and nowhere else', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    // The header a browser gets: every rule whose source matches the path
    // applies in order, and on a shared key the later rule wins.
    function permissionsFor(pathname: string): string | undefined {
      let value: string | undefined;
      for (const rule of rules) {
        if (!new RegExp(`^${rule.source}$`).test(pathname)) continue;
        const header = rule.headers.find((item) => item.key === 'Permissions-Policy');
        if (header) value = header.value;
      }
      return value;
    }
    expect(permissionsFor('/buy')).toBe(
      'camera=(self "https://widget.swapped.com" "https://sandbox.swapped.com"), microphone=(), geolocation=()'
    );
    for (const pathname of ['/', '/account', '/trade', '/demo/buy', '/buy/receipt']) {
      expect(permissionsFor(pathname)).toBe('camera=(), microphone=(), geolocation=()');
    }
  });
});
