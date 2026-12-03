import { memo } from 'react';
import { computeAxisTicks } from '../core/axis.js';
import { Axis } from './axis.js';
import { Grid } from './grid.js';

export interface PriceChartPlotProps {
  xDomain: [number, number];
  yDomain: [number, number];
  scaleX: (value: number) => number;
  scaleY: (value: number) => number;
  linePath: string;
  areaPath: string;
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  gradientId: string;
  lineColor: string;
  fillColor: string;
  formatValue: (value: number) => string;
  formatTime: (value: number) => string;
}

function PriceChartPlotLayer({
  xDomain,
  yDomain,
  scaleX,
  scaleY,
  linePath,
  areaPath,
  width,
  height,
  margin,
  gradientId,
  lineColor,
  fillColor,
  formatValue,
  formatTime,
}: PriceChartPlotProps) {
  const xTicks = computeAxisTicks(xDomain, scaleX, 6, formatTime);
  const yTicks = computeAxisTicks(yDomain, scaleY, 5, formatValue);

  return (
    <>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={fillColor} stopOpacity={0.28} />
          <stop offset="100%" stopColor={fillColor} stopOpacity={0} />
        </linearGradient>
      </defs>

      <Grid xTicks={xTicks} yTicks={yTicks} width={width} height={height} margin={margin} />

      {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
      {linePath && (
        <path
          d={linePath}
          fill="none"
          stroke={lineColor}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      <Axis
        domain={yDomain}
        scale={scaleY}
        orientation="left"
        position={margin.left}
        length={height - margin.top - margin.bottom}
        tickCount={5}
        formatTick={formatValue}
      />
      <Axis
        domain={xDomain}
        scale={scaleX}
        orientation="bottom"
        position={height - margin.bottom}
        length={width - margin.left - margin.right}
        tickCount={6}
        formatTick={formatTime}
      />
    </>
  );
}

/**
 * The parts of a price chart that depend only on the data and size: gradient,
 * grid, area, line and axes. Memoised, so a pointer move over the chart
 * re-renders the crosshair and tooltip without rebuilding these.
 */
export const PriceChartPlot = memo(PriceChartPlotLayer);
