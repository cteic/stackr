import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ProtocolSchema } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { alertableChains, protocolsForChain } from './protocols';

describe('protocolsForChain', () => {
  it('maps each chain to the protocols the health adapters actually serve', () => {
    expect(protocolsForChain('eth')).toEqual(['aave-v3', 'hyperliquid']);
    expect(protocolsForChain('sol')).toEqual(['kamino']);
    expect(protocolsForChain('stx')).toEqual(['zest', 'granite', 'arkadiko']);
  });

  it('returns no protocols for chains without lending adapters', () => {
    expect(protocolsForChain('btc')).toEqual([]);
    expect(protocolsForChain('sui')).toEqual([]);
  });
});

describe('alertableChains', () => {
  it('lists each monitorable chain exactly once', () => {
    const chains = alertableChains();
    expect(chains).toEqual(['eth', 'sol', 'stx']);
  });
});

describe('alert_subscriptions.protocol constraint', () => {
  it('accepts every protocol the app can subscribe to', () => {
    const directory = resolve(import.meta.dirname, '../../../../../supabase/migrations');
    const sql = readdirSync(directory)
      .sort()
      .map((file) => readFileSync(resolve(directory, file), 'utf8'))
      .join('\n');
    const latest = [...sql.matchAll(/check \(protocol in \(([^)]*)\)\)/g)].at(-1)?.[1] ?? '';
    const allowed = [...latest.matchAll(/'([^']+)'/g)].map((match) => match[1]);
    expect(allowed.sort()).toEqual([...ProtocolSchema.options].sort());
  });
});
