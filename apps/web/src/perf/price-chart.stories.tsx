import { formatAxisTime } from '@/lib/chart-assets';
import { PriceChart } from '@stackr/charts/react';
import { formatFiat } from '@stackr/services';
import type { Meta, StoryObj } from '@storybook/react-vite';

import { priceSeries } from './fixtures';
import { PerfScenario } from './perf-scenario';

// The /market chart: 7 days of hourly history, then the live tail grows by one
// tick per update. Each update is a new array, as appendLiveTicks returns.
const HISTORY_POINTS = 168;
const LIVE_TICKS = 60;
const series = priceSeries(HISTORY_POINTS + LIVE_TICKS);
const frames = Array.from({ length: LIVE_TICKS + 1 }, (_, i) =>
  series.slice(0, HISTORY_POINTS + i)
);
const HOVER_MOVES = 60;

function formatValue(value: number): string {
  return formatFiat(value, 'usd');
}

function formatTime(ms: number): string {
  return formatAxisTime(ms, 7);
}

function chart(data: typeof series) {
  return (
    <div className="w-[736px]">
      <PriceChart data={data} height={360} formatValue={formatValue} formatTime={formatTime} />
    </div>
  );
}

function hoverAcross(root: HTMLElement, step: number) {
  const svg = root.querySelector('svg');
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  const x = 64 + ((rect.width - 80) * step) / HOVER_MOVES;
  svg.dispatchEvent(
    new MouseEvent('mousemove', { bubbles: true, clientX: rect.left + x, clientY: rect.top + 120 })
  );
}

const meta = {
  title: 'Perf/PriceChart',
  tags: ['perf'],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const LiveTicks: Story = {
  render: () => (
    <PerfScenario
      name="PriceChart: 60 live ticks on 168 points"
      steps={LIVE_TICKS}
      render={(step) => chart(frames[step])}
    />
  ),
};

export const Hover: Story = {
  render: () => (
    <PerfScenario
      name="PriceChart: 60 pointer moves on 228 points"
      steps={HOVER_MOVES}
      render={() => chart(series)}
      interact={hoverAcross}
    />
  ),
};
