import { niceTicks } from './scales.js';

export interface TickData {
  value: number;
  position: number;
  label: string;
}

/**
 * Compute tick data for an axis.
 */
export function computeAxisTicks(
  domain: [number, number],
  scale: (v: number) => number,
  tickCount: number = 5,
  formatTick: (value: number) => string = (v) => v.toLocaleString()
): TickData[] {
  const ticks = niceTicks(domain[0], domain[1], tickCount);
  // Nice ticks round outwards past the domain; a tick outside it would sit
  // beyond the plot edge and its label would be clipped.
  const low = Math.min(domain[0], domain[1]);
  const high = Math.max(domain[0], domain[1]);
  const slack = (high - low) * 1e-9;
  const inside = ticks.filter((value) => value >= low - slack && value <= high + slack);

  return inside.map((value) => ({
    value,
    position: scale(value),
    label: formatTick(value),
  }));
}
