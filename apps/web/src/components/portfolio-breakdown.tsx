'use client';

import {
  buildAllocationSegments,
  holdingClassTotals,
  type HoldingClass,
  type HoldingValues,
} from '@/lib/allocation';
import type { ChainValue } from '@/lib/portfolio-aggregation';
import type { Chain, Currency } from '@stackr/models';
import { Card } from '@stackr/ui';

interface PortfolioBreakdownProps {
  perChain: readonly ChainValue[];
  holdings: HoldingValues;
  currency: Currency;
}

// Every chain sources its color from the theme tokens in `globals.css`, same
// as the error pages' chain bars — so the bars follow the light/dark palettes
// instead of drifting from a second, hardcoded copy.
const chainBarClasses: Record<Chain | HoldingClass, string> = {
  btc: 'bg-chain-btc',
  eth: 'bg-chain-eth',
  stx: 'bg-chain-stx',
  sol: 'bg-chain-sol',
  sui: 'bg-chain-sui',
  cash: 'bg-asset-cash',
  stocks: 'bg-asset-stocks',
  tokenized: 'bg-asset-tokenized',
  gold: 'bg-asset-gold',
  assets: 'bg-asset-other',
};

export function PortfolioBreakdown({ perChain, holdings }: PortfolioBreakdownProps) {
  const allocations = buildAllocationSegments(perChain, holdingClassTotals(holdings));
  if (allocations.length === 0) return null;

  const sorted = [...allocations].sort((a, b) => b.percentage - a.percentage);

  return (
    <Card className="p-4 mb-6">
      <h2 className="text-sm text-muted-foreground mb-3">Allocation</h2>

      {/* Stacked bar */}
      <div className="flex h-2 rounded-full overflow-hidden mb-3" aria-hidden="true">
        {sorted.map((a) => (
          <div
            key={a.key}
            data-testid={`allocation-${a.key}`}
            className={chainBarClasses[a.key]}
            style={{ width: `${a.percentage}%` }}
          />
        ))}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3">
        {sorted.map((a) => (
          <div key={a.key} className="flex items-center gap-1">
            <div className={`h-2 w-2 rounded-full ${chainBarClasses[a.key]}`} />
            <span className="text-xs text-muted-foreground">
              {a.label} {a.percentage.toFixed(1)}%
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}
