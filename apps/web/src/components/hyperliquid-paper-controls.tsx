'use client';

import { Button } from '@stackr/ui';

export interface HyperliquidPaperControlsProps {
  orderType: 'market' | 'limit';
  leverage: number;
  leveragePresets: readonly number[];
  maxLeverage: number;
  onSelectOrderType: (next: 'market' | 'limit') => void;
  onSelectLeverage: (next: number) => void;
}

export function HyperliquidPaperControls({
  orderType,
  leverage,
  leveragePresets,
  maxLeverage,
  onSelectOrderType,
  onSelectLeverage,
}: HyperliquidPaperControlsProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex gap-1">
        <Button
          size="sm"
          variant={orderType === 'market' ? 'secondary' : 'ghost'}
          className="h-7 px-2 font-mono text-xs"
          onClick={() => onSelectOrderType('market')}
        >
          Market
        </Button>
        <Button
          size="sm"
          variant={orderType === 'limit' ? 'secondary' : 'ghost'}
          className="h-7 px-2 font-mono text-xs"
          onClick={() => onSelectOrderType('limit')}
        >
          Limit
        </Button>
      </div>
      <div className="flex gap-1">
        {leveragePresets
          .filter((lev) => lev <= maxLeverage)
          .map((lev) => (
            <Button
              key={lev}
              size="sm"
              variant={leverage === lev ? 'primary' : 'ghost'}
              className="h-7 px-2 font-mono text-xs"
              onClick={() => onSelectLeverage(lev)}
            >
              {lev}x
            </Button>
          ))}
      </div>
    </div>
  );
}
