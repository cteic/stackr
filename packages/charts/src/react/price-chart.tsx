import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';

import { generateAreaPath } from '../core/area.js';
import { generateLinePath } from '../core/line.js';
import type { PriceStudies } from '../core/price-studies.js';
import { computeDomain, createLinearScale } from '../core/scales.js';
import { bisectNearest } from '../core/tooltip-math.js';
import type { DataPoint } from '../core/types.js';
import { chartColors } from '../utils/color.js';
import { Crosshair } from './crosshair.js';
import { PriceChartPlot } from './price-chart-plot.js';
import { RSI_PANE_HEIGHT } from './price-study-layers.js';
import { ChartTooltip } from './tooltip.js';

export interface PriceChartProps {
  /** Time-series points — `x` is a timestamp (ms), `y` is the price. */
  data: DataPoint[];
  studies?: PriceStudies;
  height?: number;
  lineColor?: string;
  /** Area gradient colour; defaults to `lineColor`. */
  fillColor?: string;
  interpolation?: 'linear' | 'monotone';
  /** Formats the price (left axis + tooltip). */
  formatValue?: (value: number) => string;
  /** Formats the timestamp (bottom axis + tooltip). */
  formatTime?: (value: number) => string;
  className?: string;
}

const margin = { top: 16, right: 16, bottom: 28, left: 64 };
const DEFAULT_WIDTH = 640;

// Module-level defaults keep the formatter props stable between renders, so
// the memoised plot layer is not rebuilt on every pointer move.
function defaultFormatValue(value: number): string {
  return value.toLocaleString();
}

function defaultFormatTime(value: number): string {
  return new Date(value).toLocaleDateString();
}

/**
 * A large, interactive price chart — axes, grid, gradient-filled area, and a
 * Kraken-style crosshair + tooltip that snaps to the nearest point on hover.
 * Width tracks its container (rendered 1:1 so hover maps cleanly to data).
 */
export function PriceChart({
  data,
  studies,
  height = 360,
  lineColor = chartColors.line,
  fillColor,
  interpolation = 'monotone',
  formatValue = defaultFormatValue,
  formatTime = defaultFormatTime,
  className,
}: PriceChartProps) {
  const gradientId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [hoverX, setHoverX] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fill = fillColor ?? lineColor;
  const rsi = studies?.rsi;
  const showRsi = rsi !== undefined && rsi.length >= 2;
  const fullHeight = height + (showRsi ? RSI_PANE_HEIGHT : 0);

  const geometry = useMemo(() => {
    if (data.length < 2) return null;

    const xDomain = computeDomain(data.map((point) => point.x));
    const yDomain = computeDomain(
      [
        ...data.map((point) => point.y),
        ...(studies?.bollinger ?? []).flatMap((point) => [point.lower, point.upper]),
        ...(studies?.ema ?? []).map((point) => point.y),
      ],
      0.05
    );
    const scaleX = createLinearScale({
      domain: xDomain,
      range: [margin.left, width - margin.right],
    });
    const scaleY = createLinearScale({
      domain: yDomain,
      range: [height - margin.bottom, margin.top],
    });
    const baseline = height - margin.bottom;

    return {
      scaleX,
      scaleY,
      xDomain,
      yDomain,
      linePath: generateLinePath(data, scaleX, scaleY, interpolation),
      areaPath: generateAreaPath(data, scaleX, scaleY, baseline, interpolation),
    };
  }, [data, studies, width, height, interpolation]);

  const hover = useMemo(() => {
    if (!geometry || hoverX === null) return null;
    const nearest = bisectNearest(data, hoverX, geometry.scaleX);
    if (!nearest) return null;
    return {
      px: geometry.scaleX(nearest.point.x),
      py: geometry.scaleY(nearest.point.y),
      point: nearest.point,
    };
  }, [geometry, hoverX, data]);

  const handleMove = (event: MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    setHoverX(event.clientX - rect.left);
  };

  const handleLeave = () => setHoverX(null);

  if (!geometry) {
    return <div ref={containerRef} className={className} style={{ width: '100%', height }} />;
  }

  const timeTickCount = width < 420 ? 3 : 6;

  // Keep the tooltip box inside the plot area near the edges.
  const tooltipX = hover ? Math.min(hover.px, width - margin.right - 132) : 0;
  const tooltipY = hover ? Math.max(hover.py, margin.top + 28) : 0;

  return (
    <div ref={containerRef} className={className} style={{ width: '100%' }}>
      <svg
        ref={svgRef}
        width={width}
        height={fullHeight}
        viewBox={`0 0 ${width} ${fullHeight}`}
        onMouseMove={handleMove}
        onMouseLeave={handleLeave}
        style={{ display: 'block', maxWidth: '100%' }}
      >
        <PriceChartPlot
          xDomain={geometry.xDomain}
          yDomain={geometry.yDomain}
          scaleX={geometry.scaleX}
          scaleY={geometry.scaleY}
          linePath={geometry.linePath}
          areaPath={geometry.areaPath}
          studies={studies}
          width={width}
          height={height}
          margin={margin}
          timeTickCount={timeTickCount}
          gradientId={gradientId}
          lineColor={lineColor}
          fillColor={fill}
          formatValue={formatValue}
          formatTime={formatTime}
        />

        {hover && (
          <>
            <Crosshair
              x={hover.px}
              y={hover.py}
              visible
              width={width}
              height={height}
              margin={margin}
            />
            <circle
              cx={hover.px}
              cy={hover.py}
              r={4}
              fill={lineColor}
              stroke={chartColors.tooltipBg}
              strokeWidth={2}
            />
            <ChartTooltip x={tooltipX} y={tooltipY} visible>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ opacity: 0.6, fontSize: 11 }}>{formatTime(hover.point.x)}</span>
                <span style={{ fontWeight: 600 }}>{formatValue(hover.point.y)}</span>
              </div>
            </ChartTooltip>
          </>
        )}
      </svg>
    </div>
  );
}
