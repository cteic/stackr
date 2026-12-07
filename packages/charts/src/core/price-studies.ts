import type { DataPoint } from './types.js';

export interface PriceStudySelection {
  bollinger: boolean;
  ema: boolean;
  rsi: boolean;
}

export interface BandPoint {
  x: number;
  upper: number;
  middle: number;
  lower: number;
}

export interface PriceStudies {
  bollinger?: BandPoint[];
  ema?: DataPoint[];
  rsi?: DataPoint[];
}

function bollingerBands(points: readonly DataPoint[], period: number): BandPoint[] {
  return points.flatMap(({ x }, index) => {
    if (index + 1 < period) return [];
    const window = points.slice(index + 1 - period, index + 1);
    const middle = window.reduce((sum, point) => sum + point.y, 0) / period;
    const variance = window.reduce((sum, point) => sum + (point.y - middle) ** 2, 0) / period;
    const spread = 2 * Math.sqrt(variance);
    return [{ x, upper: middle + spread, middle, lower: middle - spread }];
  });
}

function exponentialAverage(points: readonly DataPoint[], period: number): DataPoint[] {
  if (points.length < period) return [];
  const seed = points.slice(0, period);
  const start = seed.at(-1);
  if (!start) return [];

  const weight = 2 / (period + 1);
  let average = seed.reduce((sum, point) => sum + point.y, 0) / period;
  const result = [{ x: start.x, y: average }];
  for (const { x, y } of points.slice(period)) {
    average += (y - average) * weight;
    result.push({ x, y: average });
  }
  return result;
}

function relativeStrength(points: readonly DataPoint[], period: number): DataPoint[] {
  let previous: DataPoint | undefined;
  let averageGain = 0;
  let averageLoss = 0;
  const result: DataPoint[] = [];

  for (const [index, point] of points.entries()) {
    const prior = previous;
    previous = point;
    if (!prior) continue;

    const change = point.y - prior.y;
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    if (index <= period) {
      averageGain += gain / period;
      averageLoss += loss / period;
    } else {
      averageGain += (gain - averageGain) / period;
      averageLoss += (loss - averageLoss) / period;
    }
    if (index < period) continue;

    const total = averageGain + averageLoss;
    result.push({ x: point.x, y: total === 0 ? 50 : (100 * averageGain) / total });
  }
  return result;
}

export function calculatePriceStudies(
  points: readonly DataPoint[],
  selection: PriceStudySelection,
): PriceStudies {
  const studies: PriceStudies = {};
  if (selection.bollinger) studies.bollinger = bollingerBands(points, 20);
  if (selection.ema) studies.ema = exponentialAverage(points, 20);
  if (selection.rsi) studies.rsi = relativeStrength(points, 14);
  return studies;
}
