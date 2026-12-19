import { describe, expect, it } from 'vitest';

import { computeAxisTicks } from './axis.js';

describe('computeAxisTicks', () => {
  const identity = (value: number) => value;

  it('keeps every tick inside the domain so no label falls off the plot edge', () => {
    const domain: [number, number] = [133.4, 163.9];
    const ticks = computeAxisTicks(domain, identity, 5);
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) {
      expect(tick.value).toBeGreaterThanOrEqual(domain[0]);
      expect(tick.value).toBeLessThanOrEqual(domain[1]);
    }
    expect(ticks.map((tick) => tick.value)).not.toContain(130);
  });

  it('keeps a tick that lands exactly on a domain edge', () => {
    const ticks = computeAxisTicks([0, 100], identity, 5);
    expect(ticks[0]?.value).toBe(0);
    expect(ticks.at(-1)?.value).toBe(100);
  });
});
