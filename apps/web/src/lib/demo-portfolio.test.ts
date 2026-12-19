import type { Chain } from '@stackr/models';
import { BalanceSchema, HealthPositionSchema, PriceSchema, validateAddress } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import {
  DEMO_BTC_ADDRESS,
  DEMO_ETH_ADDRESS,
  DEMO_STX_ADDRESS,
  DEMO_WALLETS,
  getDemoActivities,
  getDemoBalance,
  getDemoGoldPrice,
  getDemoHealthPositions,
  getDemoPrices,
  getDemoSparkline,
  isDemoAddress,
} from './demo-portfolio';

describe('demo-portfolio synthetic fixtures', () => {
  it('ships valid, clearly synthetic addresses for every demo wallet', () => {
    for (const wallet of DEMO_WALLETS) {
      expect(validateAddress(wallet.chain, wallet.address).valid).toBe(true);
      expect(isDemoAddress(wallet.chain, wallet.address)).toBe(true);
      expect(wallet.label).toMatch(/^Demo · /);
    }
  });

  it('uses ETH counterparties that pass the same address validation as user input', () => {
    const counterparties = getDemoActivities(DEMO_WALLETS)
      .filter((activity) => activity.source === 'eth' && activity.counterparty !== 'unknown')
      .map((activity) => activity.counterparty);
    expect(counterparties.length).toBeGreaterThan(0);
    for (const address of counterparties) {
      expect(validateAddress('eth', address).valid).toBe(true);
    }
  });

  it('produces schema-valid balances for every demo wallet', () => {
    for (const wallet of DEMO_WALLETS) {
      const balance = getDemoBalance(wallet.chain, wallet.address);
      expect(balance).toBeDefined();
      expect(BalanceSchema.safeParse(balance).success).toBe(true);
    }
  });

  it('produces schema-valid prices in USD and EUR', () => {
    for (const currency of ['usd', 'eur'] as const) {
      const prices = getDemoPrices(['btc', 'eth', 'stx', 'sol'], currency);
      expect(prices).toHaveLength(4);
      for (const price of prices) {
        expect(PriceSchema.safeParse(price).success).toBe(true);
        expect(price.fiatPrice).toBeGreaterThan(0);
      }
      expect(getDemoGoldPrice(currency).fiatPerOunce).toBeGreaterThan(0);
      expect(getDemoSparkline('btc', currency)).toHaveLength(8);
    }
  });

  it('draws each demo sparkline in the direction of the 24h change shown beside it', () => {
    for (const chain of ['btc', 'eth', 'stx', 'sol', 'sui'] satisfies Chain[]) {
      const [price] = getDemoPrices([chain], 'usd');
      const line = getDemoSparkline(chain, 'usd');
      const first = line[0] ?? Number.NaN;
      const last = line[line.length - 1] ?? Number.NaN;
      expect(last).toBeCloseTo(price?.fiatPrice ?? Number.NaN, 1);
      expect(((last - first) / first) * 100).toBeCloseTo(price?.change24h ?? Number.NaN, 1);
    }
  });

  it('returns finite points when the quoted change is -100%', () => {
    const line = getDemoSparkline('sol', 'usd', { sol: { usdPrice: 150, change24h: -100 } });
    expect(line.every((point) => Number.isFinite(point))).toBe(true);
  });

  it('turns the sparkline down when a live seed reports a falling 24h change', () => {
    const line = getDemoSparkline('sol', 'usd', { sol: { usdPrice: 150, change24h: -3 } });
    expect(line[line.length - 1] ?? 0).toBeLessThan(line[0] ?? 0);
  });

  it('produces schema-valid lending health positions for Aave v3 and Granite', () => {
    const positions = getDemoHealthPositions({
      eth: [DEMO_ETH_ADDRESS],
      stx: [DEMO_STX_ADDRESS],
    });
    expect(positions).toHaveLength(2);
    for (const pos of positions) {
      expect(HealthPositionSchema.safeParse(pos).success).toBe(true);
    }
  });

  it('produces reverse-chronological synthetic activities for demo wallets only', () => {
    const items = getDemoActivities(DEMO_WALLETS, Date.UTC(2026, 11, 15, 8, 0, 0));
    expect(items.length).toBeGreaterThanOrEqual(6);
    expect(items[0]?.wallet).toBe(DEMO_BTC_ADDRESS);
    for (let i = 1; i < items.length; i += 1) {
      const prev = new Date(items[i - 1]!.timestamp).getTime();
      const curr = new Date(items[i]!.timestamp).getTime();
      expect(prev).toBeGreaterThanOrEqual(curr);
    }
  });
});
