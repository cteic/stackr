import type { NftAsset } from '@stackr/models';
import { NftSourceUnavailableError } from '@stackr/services';
import { describe, expect, it } from 'vitest';

import {
  classifyNftErrors,
  mergeNftAssets,
  nftQueryPairs,
  shouldRetryNftRead,
} from './use-nft-holdings.js';

function asset(tokenId: string, owner: string): NftAsset {
  return {
    chain: 'stx',
    protocol: 'sip9',
    contractId: 'SP000.collection',
    tokenId,
    name: `Token #${tokenId}`,
    media: { url: `https://ipfs.io/ipfs/Qm/${tokenId}`, contentType: 'image/png' },
    owner,
  };
}

describe('nftQueryPairs', () => {
  it('pairs the SIP-9 and Ordinals adapters with their respective chains', () => {
    const pairs = nftQueryPairs({ stx: ['SP1', 'SP2'], btc: ['bc1p1'], eth: ['0xabc'] });
    const byProtocol = pairs.map(({ adapter, address }) => `${adapter.protocol}:${address}`);
    expect(byProtocol).toContain('sip9:SP1');
    expect(byProtocol).toContain('sip9:SP2');
    expect(byProtocol).toContain('ordinal:bc1p1');
    // No NFT adapter serves EVM yet, so the EVM address yields no pair.
    expect(byProtocol).not.toContain('sip9:0xabc');
    expect(byProtocol).not.toContain('ordinal:0xabc');
  });

  it('returns no pairs when no addresses are supplied', () => {
    expect(nftQueryPairs({})).toEqual([]);
  });
});

describe('mergeNftAssets', () => {
  it('concatenates every adapter × address result', () => {
    const merged = mergeNftAssets([[asset('1', 'SP1'), asset('2', 'SP1')], [asset('3', 'SP2')]]);
    expect(merged.map((a) => a.tokenId)).toEqual(['1', '2', '3']);
  });

  it('drops undefined results (errored / loading) but keeps the rest — per-adapter isolation', () => {
    const merged = mergeNftAssets([[asset('1', 'SP1')], undefined, [asset('2', 'SP2')]]);
    expect(merged.map((a) => a.tokenId)).toEqual(['1', '2']);
  });

  it('returns an empty array when every query is a miss', () => {
    expect(mergeNftAssets([undefined, undefined])).toEqual([]);
  });
});

describe('classifyNftErrors', () => {
  it('treats an unconfigured source as unavailable, not as a failed read', () => {
    const result = classifyNftErrors([
      { protocol: 'sip9', error: null },
      { protocol: 'ordinal', error: new NftSourceUnavailableError('ordinal', 'not configured') },
    ]);
    expect(result).toEqual({ failedProtocols: [], unavailableProtocols: ['ordinal'] });
  });

  it('keeps a real failure scoped to the protocol that failed', () => {
    const result = classifyNftErrors([
      { protocol: 'sip9', error: undefined },
      { protocol: 'ordinal', error: new Error('Failed to fetch Ordinals: 502') },
      { protocol: 'ordinal', error: new Error('Failed to fetch Ordinals: 502') },
    ]);
    expect(result).toEqual({ failedProtocols: ['ordinal'], unavailableProtocols: [] });
  });
});

describe('shouldRetryNftRead', () => {
  it('never retries an unconfigured source but retries real failures up to the cap', () => {
    expect(shouldRetryNftRead(0, new NftSourceUnavailableError('ordinal', 'x'))).toBe(false);
    expect(shouldRetryNftRead(0, new Error('boom'))).toBe(true);
    expect(shouldRetryNftRead(3, new Error('boom'))).toBe(false);
  });
});
