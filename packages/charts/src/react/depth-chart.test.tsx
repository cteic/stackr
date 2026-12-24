// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { DepthOrder } from '../core/types.js';
import { DepthChart } from './depth-chart.js';

declare global {
  // React reads this flag to allow act() outside a test renderer.
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

const bids: DepthOrder[] = [
  { price: 49_990, amount: 2, cumulativeAmount: 2 },
  { price: 49_800, amount: 1, cumulativeAmount: 3 },
];
const asks: DepthOrder[] = [
  { price: 50_010, amount: 2, cumulativeAmount: 2 },
  { price: 50_200, amount: 1, cumulativeAmount: 3 },
];

// jsdom has no layout and no ResizeObserver. This stand-in keeps each
// callback so a test can report a container width when it chooses to.
const observers: ResizeObserverCallback[] = [];

class ManualResizeObserver implements ResizeObserver {
  constructor(callback: ResizeObserverCallback) {
    observers.push(callback);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

const idleObserver: ResizeObserver = { observe() {}, unobserve() {}, disconnect() {} };

function reportWidth(target: Element, width: number) {
  const entry: ResizeObserverEntry = {
    target,
    contentRect: new DOMRect(0, 0, width, 260),
    borderBoxSize: [],
    contentBoxSize: [],
    devicePixelContentBoxSize: [],
  };
  act(() => {
    for (const callback of observers) callback([entry], idleObserver);
  });
}

let root: Root | undefined;
let container: HTMLDivElement | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = ManualResizeObserver;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  observers.length = 0;
});

function renderChart(): HTMLDivElement {
  const host = document.createElement('div');
  container = host;
  document.body.append(host);
  const mounted = createRoot(host);
  root = mounted;
  act(() => mounted.render(<DepthChart bids={bids} asks={asks} dimensions={{ height: 260 }} />));
  return host;
}

describe('DepthChart width', () => {
  it('draws nothing wider than its container before the container is measured', () => {
    const host = renderChart();
    expect(host.querySelector('svg')).toBeNull();
    const holder = host.firstElementChild;
    if (!(holder instanceof HTMLElement)) throw new Error('chart did not render its holder');
    expect(holder.style.width).toBe('100%');
    expect(holder.style.height).toBe('260px');
  });

  it('draws at the measured width once the container reports one', () => {
    const host = renderChart();
    const holder = host.firstElementChild;
    if (!holder) throw new Error('chart did not render its holder');
    reportWidth(holder, 317);
    const svg = host.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('317');
    expect(svg?.querySelectorAll('path').length).toBe(4);
  });
});
