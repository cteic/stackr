'use client';

import {
  formatEuroCents,
  type TourBook,
  type TourCandle,
  type TourDepthLevel,
} from '@/lib/tour/tour-model';

function linePath(values: readonly number[], width: number, height: number, pad = 8): string {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const last = Math.max(values.length - 1, 1);
  return values
    .map((value, index) => {
      const x = pad + ((width - pad * 2) * index) / last;
      const y = pad + ((height - pad * 2) * (high - value)) / span;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export interface ValueChartProps {
  series: readonly number[];
  /** Full description for assistive tech. Carries no figures when masked. */
  summary: string;
}

export function ValueChart({ series, summary }: ValueChartProps) {
  const width = 640;
  const height = 180;
  const path = linePath(series, width, height);
  const end = path.slice(path.lastIndexOf('L') + 1).split(',');
  return (
    <svg
      role="img"
      aria-label={summary}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-28 w-full sm:h-48"
    >
      {[0, 1, 2, 3].map((line) => (
        <path
          key={line}
          d={`M0 ${8 + ((height - 16) / 3) * line}H${width}`}
          stroke="var(--color-border)"
          strokeDasharray="3 5"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <path d={`${path} V${height} H8 Z`} fill="var(--color-primary)" opacity="0.16" />
      <path
        d={path}
        fill="none"
        stroke="var(--color-primary)"
        strokeWidth="2.4"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle
        cx={end[0]}
        cy={end[1]}
        r="4"
        fill="var(--color-foreground)"
        stroke="var(--color-primary)"
        strokeWidth="2.5"
      />
    </svg>
  );
}

export interface SparklineProps {
  series: readonly number[];
  /** The 24h change in percent. Null when unknown, which draws a neutral line. */
  changePercent: number | null;
}

function sparklineStroke(changePercent: number | null): string {
  if (changePercent === null) return 'var(--color-muted-foreground)';
  return changePercent >= 0 ? 'var(--color-success)' : 'var(--color-destructive)';
}

export function Sparkline({ series, changePercent }: SparklineProps) {
  return (
    <svg aria-hidden viewBox="0 0 120 40" className="hidden h-10 w-28 md:block">
      <path
        d={linePath(series, 120, 40, 4)}
        fill="none"
        stroke={sparklineStroke(changePercent)}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface CandleChartProps {
  candles: readonly TourCandle[];
  /** Real prices rather than the sample shape. */
  live: boolean;
}

function euros(value: number | undefined): string {
  return value === undefined ? '' : formatEuroCents(Math.round(value * 100));
}

export function CandleChart({ candles, live }: CandleChartProps) {
  const width = 720;
  const height = 300;
  const low = Math.min(...candles.map((candle) => candle.low));
  const high = Math.max(...candles.map((candle) => candle.high));
  const y = (price: number) => 10 + ((height - 20) * (high - price)) / (high - low || 1);
  const step = width / candles.length;
  const first = candles[0];
  const last = candles[candles.length - 1];
  return (
    <svg
      role="img"
      aria-label={
        live
          ? `BTC/EUR candles for the last 24 hours. Opens near ${euros(first?.open)} and closes at ${euros(last?.close)}. Real prices from CoinGecko.`
          : `Sample BTC/EUR candles. Opens near ${euros(first?.open)} and closes at ${euros(last?.close)}. Sample data, not real prices.`
      }
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-64 w-full sm:h-80"
    >
      {candles.map((candle, index) => {
        const up = candle.close >= candle.open;
        const colour = up ? 'var(--color-success)' : 'var(--color-destructive)';
        const x = index * step + step / 2;
        const top = y(Math.max(candle.open, candle.close));
        const body = Math.max(Math.abs(y(candle.open) - y(candle.close)), 1.5);
        return (
          <g key={index}>
            <path
              d={`M${x} ${y(candle.high)}V${y(candle.low)}`}
              stroke={colour}
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x={x - step * 0.32}
              y={top}
              width={step * 0.64}
              height={body}
              fill={up ? colour : 'var(--color-card)'}
              stroke={colour}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
    </svg>
  );
}

export interface DepthChartProps {
  book: TourBook;
}

export function DepthChart({ book }: DepthChartProps) {
  const { bids, asks } = book;
  const width = 720;
  const height = 300;
  const max = Math.max(...bids.map((l) => l.cumulativeSats), ...asks.map((l) => l.cumulativeSats));
  const y = (size: number) => height - 6 - ((height - 20) * size) / (max || 1);
  const half = width / 2;
  const side = (levels: readonly TourDepthLevel[], direction: 1 | -1) => {
    const step = (half - 8) / levels.length;
    const points = levels.map((level, index) => {
      const x = half + direction * (4 + index * step);
      const next = half + direction * (4 + (index + 1) * step);
      return `L${x} ${y(level.cumulativeSats)} L${next} ${y(level.cumulativeSats)}`;
    });
    const edge = half + direction * (4 + levels.length * step);
    return `M${half + direction * 4} ${height} ${points.join(' ')} L${edge} ${height} Z`;
  };
  return (
    <svg
      role="img"
      aria-label={`${book.source === 'live' ? 'Live Kraken' : 'Sample'} BTC/EUR order book depth. Bids build to the left of ${formatEuroCents(book.bestBidCents)} and asks to the right of ${formatEuroCents(book.bestAskCents)}.${book.source === 'live' ? '' : ' Sample data, not a live book.'}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-64 w-full sm:h-80"
    >
      <path
        d={side(bids, -1)}
        fill="var(--color-success)"
        fillOpacity="0.18"
        stroke="var(--color-success)"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={side(asks, 1)}
        fill="var(--color-destructive)"
        fillOpacity="0.18"
        stroke="var(--color-destructive)"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={`M${half} 0V${height}`}
        stroke="var(--color-border)"
        strokeDasharray="3 5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function AllocationRing({ shareBps, label }: { shareBps: number; label: string }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const filled = (circumference * shareBps) / 10_000;
  return (
    <svg aria-hidden viewBox="0 0 140 140" className="mx-auto h-40 w-40">
      <circle
        cx="70"
        cy="70"
        r={radius}
        fill="none"
        stroke="var(--color-chain-stx)"
        strokeWidth="14"
      />
      <circle
        cx="70"
        cy="70"
        r={radius}
        fill="none"
        stroke="var(--color-chain-btc)"
        strokeWidth="14"
        strokeDasharray={`${filled} ${circumference - filled}`}
        transform="rotate(-90 70 70)"
      />
      <text x="70" y="70" textAnchor="middle" className="fill-foreground font-mono text-[20px]">
        {(shareBps / 100).toFixed(1)}%
      </text>
      <text
        x="70"
        y="90"
        textAnchor="middle"
        className="fill-muted-foreground font-mono text-[11px]"
      >
        {label}
      </text>
    </svg>
  );
}
