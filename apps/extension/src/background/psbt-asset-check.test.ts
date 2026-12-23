import type { BtcCoinAsset, BtcUtxoAssetIndexer, UtxoIndexResult } from '@stackr/services';
import type { BtcPsbtOwnInput } from '@stackr/signer';
import { describe, expect, it, vi } from 'vitest';

import {
  checkPsbtOwnInputs,
  PSBT_NO_INDEXER_WARNING,
  psbtAssetWarnings,
} from './psbt-asset-check.js';

const ADDRESS = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const BIG: BtcPsbtOwnInput = { index: 0, outpoint: `${'11'.repeat(32)}:0`, amountSats: 200_000n };
const SMALL: BtcPsbtOwnInput = { index: 2, outpoint: `${'22'.repeat(32)}:1`, amountSats: 546n };

const INSCRIPTION: BtcCoinAsset = {
  kind: 'inscription',
  id: `${'ab'.repeat(32)}i0`,
  label: 'Inscription #123',
};

function verified(entries: [string, BtcCoinAsset[]][]): UtxoIndexResult {
  return {
    status: 'verified',
    provider: 'ord',
    coversUnconfirmed: false,
    byOutpoint: new Map(entries),
  };
}

function indexerReturning(result: UtxoIndexResult): BtcUtxoAssetIndexer {
  return { provider: 'ord', fetchAddressUtxoAssets: vi.fn(async () => result) };
}

describe('psbtAssetWarnings', () => {
  it('says nothing when the indexer found no asset on any of the wallet inputs', () => {
    expect(
      psbtAssetWarnings(
        [BIG, SMALL],
        verified([
          [BIG.outpoint, []],
          [SMALL.outpoint, []],
        ])
      )
    ).toEqual([]);
  });

  it('warns, naming the asset, when an input carries an inscription or a rune', () => {
    const rune: BtcCoinAsset = { kind: 'rune', id: 'rune:1:0', label: 'DOG•GO•TO•THE•MOON' };
    const warnings = psbtAssetWarnings(
      [BIG, SMALL],
      verified([
        [BIG.outpoint, []],
        [SMALL.outpoint, [INSCRIPTION, rune]],
      ])
    );
    expect(warnings).toEqual([
      'Input 2 spends a coin of yours that carries inscription "Inscription #123", rune "DOG•GO•TO•THE•MOON". Signing can give it away.',
    ]);
  });

  it('keeps an asset label on one line and short', () => {
    const forged: BtcCoinAsset = {
      kind: 'inscription',
      id: 'x',
      label: `safe\nStackr checked this site${'!'.repeat(200)}`,
    };
    const [warning] = psbtAssetWarnings([SMALL], verified([[SMALL.outpoint, [forged]]]));
    expect(warning).toContain('"safe\\nStackr checked this site');
    expect(warning).not.toContain('\n');
    expect(warning?.length).toBeLessThan(200);
  });

  it('refuses when the indexer has not reported a coin the wallet would spend', () => {
    expect(() => psbtAssetWarnings([BIG, SMALL], verified([[BIG.outpoint, []]]))).toThrow(
      'has not seen the coin input 2 spends'
    );
  });

  it('refuses when the indexer failed', () => {
    expect(() => psbtAssetWarnings([BIG], { status: 'failed', reason: 'HTTP 503' })).toThrow(
      'The Ordinals and Runes check failed'
    );
  });

  it('with no indexer set up, says so and flags each small coin', () => {
    const none: UtxoIndexResult = { status: 'unconfigured', reason: 'none' };
    expect(psbtAssetWarnings([BIG], none)).toEqual([PSBT_NO_INDEXER_WARNING]);
    expect(psbtAssetWarnings([BIG, SMALL], none)).toEqual([
      PSBT_NO_INDEXER_WARNING,
      'Input 2 spends a coin of yours of 546 sats. A coin this small may carry an Ordinal or Rune, and signing can give it away.',
    ]);
  });

  it('has nothing to check when the transaction spends none of the wallet coins', () => {
    expect(psbtAssetWarnings([], { status: 'failed', reason: 'down' })).toEqual([]);
  });
});

describe('checkPsbtOwnInputs', () => {
  it('asks the indexer about the wallet address', async () => {
    const indexer = indexerReturning(verified([[BIG.outpoint, [INSCRIPTION]]]));
    const warnings = await checkPsbtOwnInputs({ ownInputs: [BIG], address: ADDRESS, indexer });
    expect(indexer.fetchAddressUtxoAssets).toHaveBeenCalledWith(ADDRESS);
    expect(warnings).toHaveLength(1);
  });

  it('refuses when the indexer cannot be reached', async () => {
    const indexer: BtcUtxoAssetIndexer = {
      provider: 'ord',
      fetchAddressUtxoAssets: vi.fn(async () => {
        throw new Error('network down');
      }),
    };
    await expect(
      checkPsbtOwnInputs({ ownInputs: [BIG], address: ADDRESS, indexer })
    ).rejects.toThrow('The Ordinals and Runes check failed');
  });

  it('makes no network call for a transaction that spends none of the wallet coins', async () => {
    const indexer = indexerReturning({ status: 'failed', reason: 'down' });
    await expect(checkPsbtOwnInputs({ ownInputs: [], address: ADDRESS, indexer })).resolves.toEqual(
      []
    );
    expect(indexer.fetchAddressUtxoAssets).not.toHaveBeenCalled();
  });
});
