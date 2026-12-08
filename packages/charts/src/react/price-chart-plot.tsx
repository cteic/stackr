import { memo } from 'react';

import { computeAxisTicks } from '../core/axis.js';
import type { PriceStudies } from '../core/price-studies.js';
import { Axis } from './axis.js';
import { Grid } from './grid.js';
import { PriceStudyLayers, RsiPane } from './price-study-layers.js';

export interface PriceChartPlotProps {
  xDomain: [number, number];
  yDomain: [number, number];
  scaleX: (value: number) => number;
  scaleY: (value: number) => number;
  linePath: string;
  areaPath: string;
  studies?: PriceStudies;
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  timeTickCount: number;
  gradientId: string;
  lineColor: string;
  fillColor: string;
  formatValue: (value: number) => string;
  formatTime: (value: number) => string;
}

interface PricePathsProps {
  linePath: string;
  areaPath: string;
  gradientId: string;
  lineColor: string;
  fillColor: string;
}

function PricePaths({ linePath, areaPath, gradientId, lineColor, fillColor }: PricePathsProps) {
  return (
    <>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={fillColor} stopOpacity={0.28} />
          <stop offset="100%" stopColor={fillColor} stopOpacity={0} />
        </linearGradient>
      </defs>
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
    </>
  );
}

interface PriceAxesProps {
  xDomain: [number, number];
  yDomain: [number, number];
  scaleX: (value: number) => number;
  scaleY: (value: number) => number;
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  timeTickCount: number;
  formatValue: (value: number) => string;
  formatTime: (value: number) => string;
}

function PriceAxes({
  xDomain,
  yDomain,
  scaleX,
  scaleY,
  width,
  height,
  margin,
  timeTickCount,
  formatValue,
  formatTime,
}: PriceAxesProps) {
  return (
    <>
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
        tickCount={timeTickCount}
        formatTick={formatTime}
      />
    </>
  );
}

function PriceChartPlotLayer({
  xDomain,
  yDomain,
  scaleX,
  scaleY,
  linePath,
  areaPath,
  studies,
  width,
  height,
  margin,
  timeTickCount,
  gradientId,
  lineColor,
  fillColor,
  formatValue,
  formatTime,
}: PriceChartPlotProps) {
  const xTicks = computeAxisTicks(xDomain, scaleX, timeTickCount, formatTime);
  const yTicks = computeAxisTicks(yDomain, scaleY, 5, formatValue);
  const rsi = studies?.rsi;

  return (
    <>
      <Grid xTicks={xTicks} yTicks={yTicks} width={width} height={height} margin={margin} />
      <PricePaths
        linePath={linePath}
        areaPath={areaPath}
        gradientId={gradientId}
        lineColor={lineColor}
        fillColor={fillColor}
      />
      {studies && <PriceStudyLayers studies={studies} scaleX={scaleX} scaleY={scaleY} />}
      <PriceAxes
        xDomain={xDomain}
        yDomain={yDomain}
        scaleX={scaleX}
        scaleY={scaleY}
        width={width}
        height={height}
        margin={margin}
        timeTickCount={timeTickCount}
        formatValue={formatValue}
        formatTime={formatTime}
      />
      {rsi !== undefined && rsi.length >= 2 && (
        <RsiPane
          data={rsi}
          scaleX={scaleX}
          left={margin.left}
          right={width - margin.right}
          top={height}
        />
      )}
    </>
  );
}

/**
 * The parts of a price chart that depend only on the data, studies and size:
 * gradient, grid, area, line, study overlays, axes and the RSI pane. Memoised,
 * so a pointer move over the chart re-renders the crosshair and tooltip
 * without rebuilding these.
 */
export const PriceChartPlot = memo(PriceChartPlotLayer);
