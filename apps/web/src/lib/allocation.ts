import { chainMeta } from '@stackr/models';
import type { Chain } from '@stackr/models';
import { isKrakenTokenizedSymbol } from '@stackr/services';

import type { ChainValue } from './portfolio-aggregation';

/** The non-crypto asset classes that share the allocation bar with each chain. */
export type HoldingClass = 'cash' | 'stocks' | 'tokenized' | 'gold' | 'assets';

export interface AllocationSegment {
  key: Chain | HoldingClass;
  label: string;
  fiatValue: number;
  percentage: number;
}

export interface HoldingClassTotals {
  cash: number;
  stocks: number;
  tokenized: number;
  gold: number;
  assets: number;
}

export interface StockValue {
  symbol: string;
  fiatValue: number;
}

export interface HoldingValues {
  cash: number;
  gold: number;
  assets: number;
  stocks: readonly StockValue[];
}

/** Totals per holding class, with tokenized stocks split out from the rest. */
export function holdingClassTotals({
  cash,
  gold,
  assets,
  stocks,
}: HoldingValues): HoldingClassTotals {
  let tokenized = 0;
  let plain = 0;
  for (const stock of stocks) {
    if (isKrakenTokenizedSymbol(stock.symbol)) tokenized += stock.fiatValue;
    else plain += stock.fiatValue;
  }
  return { cash, stocks: plain, tokenized, gold, assets };
}

const HOLDING_CLASS_LABELS: Record<HoldingClass, string> = {
  cash: 'Cash',
  stocks: 'Stocks',
  tokenized: 'Tokenized stocks',
  gold: 'Gold',
  assets: 'Other assets',
};

const HOLDING_CLASS_ORDER: readonly HoldingClass[] = [
  'cash',
  'stocks',
  'tokenized',
  'gold',
  'assets',
];

/**
 * Every asset class that counts toward the total, as one share of the bar.
 * Percentages are taken over the sum of the segments, so the bar always fills
 * 100% whatever the classes are.
 */
export function buildAllocationSegments(
  perChain: readonly ChainValue[],
  holdings: HoldingClassTotals
): AllocationSegment[] {
  const entries: Omit<AllocationSegment, 'percentage'>[] = [
    ...perChain.map(({ chain, fiatValue }) => ({
      key: chain,
      label: chainMeta[chain].symbol,
      fiatValue,
    })),
    ...HOLDING_CLASS_ORDER.map((holdingClass) => ({
      key: holdingClass,
      label: HOLDING_CLASS_LABELS[holdingClass],
      fiatValue: holdings[holdingClass],
    })),
  ].filter((entry) => Number.isFinite(entry.fiatValue) && entry.fiatValue > 0);

  const total = entries.reduce((sum, entry) => sum + entry.fiatValue, 0);
  if (total <= 0) return [];

  return entries
    .map((entry) => ({ ...entry, percentage: (entry.fiatValue / total) * 100 }))
    .sort((a, b) => b.percentage - a.percentage);
}
