import { describe, expect, it } from 'vitest';

import {
  buildBuyUrl,
  buyUrlForChain,
  defaultRampAssetForChain,
  findRampAsset,
  parseBuyQuery,
  RAMP_ASSETS,
} from './index.js';

const BTC_ADDRESS = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';
const ETH_ADDRESS = '0x52908400098527886e0f7030069857d2e4169ee7';

function asset(code: string) {
  const found = findRampAsset(code);
  if (!found) throw new Error(`no ramp asset ${code}`);
  return found;
}

describe('ramp assets', () => {
  it('names every asset with a network-suffixed Swapped code', () => {
    for (const { code } of RAMP_ASSETS) {
      expect(code).toMatch(/^[A-Z]+_[A-Z]+$/);
    }
  });

  it('offers the native coin first on a chain Swapped supports', () => {
    expect(defaultRampAssetForChain('btc')?.code).toBe('BTC_BITCOIN');
    expect(defaultRampAssetForChain('eth')?.code).toBe('ETH_ETHEREUM');
    expect(defaultRampAssetForChain('sol')?.code).toBe('SOL_SOLANA');
  });

  it('offers nothing on a chain Swapped does not sell', () => {
    expect(defaultRampAssetForChain('stx')).toBeUndefined();
    expect(defaultRampAssetForChain('sui')).toBeUndefined();
  });
});

describe('buy links', () => {
  it('round-trips an asset and address through the /buy query', () => {
    const url = buildBuyUrl('https://stackr.ie', {
      asset: asset('BTC_BITCOIN'),
      address: ` ${BTC_ADDRESS} `,
    });
    expect(url).toBe(`https://stackr.ie/buy?asset=BTC_BITCOIN&address=${BTC_ADDRESS}`);
    expect(parseBuyQuery(new URL(url ?? '').searchParams)).toEqual({
      asset: asset('BTC_BITCOIN'),
      address: BTC_ADDRESS,
    });
  });

  it('refuses to build a link to an address from the wrong chain', () => {
    expect(
      buildBuyUrl('https://stackr.ie', { asset: asset('BTC_BITCOIN'), address: ETH_ADDRESS })
    ).toBeUndefined();
  });

  it('refuses to build a link for an asset that is not in the list', () => {
    expect(
      buildBuyUrl('https://stackr.ie', {
        asset: { code: 'DOGE_DOGECOIN', label: 'DOGE', chain: 'btc' },
        address: BTC_ADDRESS,
      })
    ).toBeUndefined();
  });

  it('checks the address against the listed chain, not the chain passed in', () => {
    // A descriptor that claims BTC is an Ethereum asset. The page would read the
    // link as BTC and drop the address, so no link is built.
    expect(
      buildBuyUrl('https://stackr.ie', {
        asset: { code: 'BTC_BITCOIN', label: 'BTC', chain: 'eth' },
        address: ETH_ADDRESS,
      })
    ).toBeUndefined();
  });

  it('keeps the asset but drops an address that is not valid for it', () => {
    const params = new URLSearchParams({ asset: 'BTC_BITCOIN', address: ETH_ADDRESS });
    expect(parseBuyQuery(params)).toEqual({ asset: asset('BTC_BITCOIN') });
  });

  it('ignores an address when the asset is unknown or missing', () => {
    expect(parseBuyQuery(new URLSearchParams({ asset: 'DOGE', address: BTC_ADDRESS }))).toEqual({});
    expect(parseBuyQuery(new URLSearchParams({ address: BTC_ADDRESS }))).toEqual({});
  });
});

describe('buy link for a receive address', () => {
  it('links to the chain native coin on stackr.ie', () => {
    expect(buyUrlForChain('eth', ETH_ADDRESS)).toBe(
      `https://stackr.ie/buy?asset=ETH_ETHEREUM&address=${ETH_ADDRESS}`
    );
  });

  it('has no link on a chain Swapped does not sell', () => {
    expect(buyUrlForChain('stx', 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7')).toBeUndefined();
    expect(buyUrlForChain('sui', `0x${'a'.repeat(64)}`)).toBeUndefined();
  });

  it('has no link when the address does not belong to the chain', () => {
    expect(buyUrlForChain('btc', ETH_ADDRESS)).toBeUndefined();
  });
});
