'use client';

import { CANDLE_INTERVALS } from '@/lib/chart-views';
import type { CandleInterval } from '@stackr/models';
import { Button } from '@stackr/ui';

interface CandleIntervalControlsProps {
  interval: CandleInterval;
  onChange: (interval: CandleInterval) => void;
}

export function CandleIntervalControls({ interval, onChange }: CandleIntervalControlsProps) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div role="group" aria-label="Candle interval" className="flex flex-wrap gap-2">
        {CANDLE_INTERVALS.map(({ value, label }) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={value === interval ? 'primary' : 'outline'}
            aria-pressed={value === interval}
            onClick={() => onChange(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Candles are quoted in USD.</p>
    </div>
  );
}
