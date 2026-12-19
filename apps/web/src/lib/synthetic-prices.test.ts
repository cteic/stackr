import type { Price } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { cryptoPair } from './chart-assets';
import { generateSyntheticPriceHistory, getDemoPrices, getDemoSparkline } from './demo-portfolio';
import {
  FIXED_SYNTHETIC_PRICES,
  mergeSyntheticSeeds,
  parseSyntheticSeeds,
  syntheticUsdPrice,
  type SyntheticPriceSeeds,
} from './synthetic-prices';

function livePrice(chain: Price['chain'], usdPrice: number): Price {
  return {
    chain,
    usdPrice,
    fiatPrice: usdPrice,
    currency: 'usd',
    change24h: -1.5,
    updatedAt: new Date(0).toISOString(),
  };
}

function everySyntheticBtcPrice(seeds: SyntheticPriceSeeds) {
  const history = generateSyntheticPriceHistory('btc', 7, 'usd', Date.now(), seeds);
  return {
    chartLast: history[history.length - 1]?.price,
    bookMid: cryptoPair('btc', seeds).midPrice,
    demoValuation: getDemoPrices(['btc'], 'usd', seeds)[0]?.usdPrice,
    sparklineLast: getDemoSparkline('btc', 'usd', seeds).at(-1),
  };
}

describe('synthetic prices', () => {
  it('gives the mock chart, the mock book and the demo portfolio one BTC price from the fixed table', () => {
    const fixed = FIXED_SYNTHETIC_PRICES.btc.usdPrice;
    expect(everySyntheticBtcPrice({})).toEqual({
      chartLast: fixed,
      bookMid: fixed,
      demoValuation: fixed,
      sparklineLast: fixed,
    });
  });

  it('moves every synthetic view to the live price once one is seeded', () => {
    const seeds = mergeSyntheticSeeds({}, [livePrice('btc', 46_612.5)]);
    expect(everySyntheticBtcPrice(seeds)).toEqual({
      chartLast: 46_612.5,
      bookMid: 46_612.5,
      demoValuation: 46_612.5,
      sparklineLast: 46_612.5,
    });
    expect(getDemoPrices(['btc'], 'usd', seeds)[0]?.change24h).toBe(-1.5);
  });

  it('keeps the first seed for the session and ignores unusable quotes', () => {
    const first = mergeSyntheticSeeds({}, [livePrice('btc', 46_000), livePrice('eth', 0)]);
    const second = mergeSyntheticSeeds(first, [livePrice('btc', 47_000)]);
    expect(syntheticUsdPrice('btc', second)).toBe(46_000);
    expect(syntheticUsdPrice('eth', second)).toBe(FIXED_SYNTHETIC_PRICES.eth.usdPrice);
    expect(mergeSyntheticSeeds(first, [livePrice('btc', 47_000)])).toBe(first);
  });

  it('drops unknown chains and unusable prices when reading stored seeds', () => {
    expect(
      parseSyntheticSeeds({
        btc: { usdPrice: 46_000, change24h: 'x' },
        eth: { usdPrice: -1, change24h: 0 },
        doge: { usdPrice: 1, change24h: 0 },
        sol: 'nope',
      })
    ).toEqual({ btc: { usdPrice: 46_000, change24h: 0 } });
    expect(parseSyntheticSeeds(null)).toEqual({});
  });

  it('keeps the sparkline shape for a coin priced below a dollar', () => {
    const seeds = mergeSyntheticSeeds({}, [livePrice('stx', 0.2)]);
    const sparkline = getDemoSparkline('stx', 'usd', seeds);
    expect(new Set(sparkline).size).toBe(sparkline.length);
    expect(sparkline.at(-1)).toBe(0.2);
  });
});
