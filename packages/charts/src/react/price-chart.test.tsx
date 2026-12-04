// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { DataPoint } from '../core/types.js';
import { PriceChart } from './price-chart.js';

declare global {
  // React reads this flag to allow act() outside a test renderer.
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

const points: DataPoint[] = Array.from({ length: 48 }, (_, i) => ({
  x: Date.UTC(2026, 0, 1) + i * 3_600_000,
  y: 100 + Math.sin(i / 4) * 10,
}));

let root: Root | undefined;
let container: HTMLDivElement | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no ResizeObserver. The chart keeps its default width without it.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

function renderChart(formatTime: (ms: number) => string) {
  container = document.createElement('div');
  document.body.append(container);
  const mounted = createRoot(container);
  root = mounted;
  act(() => mounted.render(<PriceChart data={points} formatTime={formatTime} />));
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('chart did not render an svg');
  return svg;
}

function moveTo(svg: SVGSVGElement, clientX: number) {
  act(() => {
    svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX, clientY: 100 }));
  });
}

describe('PriceChart hover', () => {
  it('shows the hovered point in the tooltip', () => {
    const svg = renderChart((ms) => `t${ms}`);
    moveTo(svg, 64);
    expect(svg.textContent).toContain(`t${points[0].x}`);
  });

  it('moves the tooltip to the new point and keeps the axis labels', () => {
    const svg = renderChart((ms) => `t${ms}`);
    const axisLabels = () =>
      Array.from(svg.querySelectorAll('text'), (text) => text.textContent ?? '');
    moveTo(svg, 64);
    const labelsBefore = axisLabels();

    moveTo(svg, 400);

    expect(svg.textContent).not.toContain(`t${points[0].x}`);
    expect(axisLabels()).toEqual(labelsBefore);
  });

  it('formats only the tooltip time on a pointer move, not the axis ticks', () => {
    const formatTime = vi.fn((ms: number) => new Date(ms).toISOString());
    const svg = renderChart(formatTime);
    moveTo(svg, 200);
    formatTime.mockClear();

    moveTo(svg, 300);

    // One call for the tooltip label. Rebuilding the axis would add a call per tick.
    expect(formatTime).toHaveBeenCalledTimes(1);
  });
});
