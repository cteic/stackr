import { DepthChart } from '@stackr/charts/react';
import type { Meta, StoryObj } from '@storybook/react-vite';

import { orderBookFeed } from './fixtures';
import { PerfScenario } from './perf-scenario';

// The /market depth chart: a 25-level book per side, one new book per update.
const UPDATES = 60;
const feed = orderBookFeed(UPDATES + 1);
const dimensions = { height: 300 };

const meta = {
  title: 'Perf/DepthChart',
  tags: ['perf'],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const BookUpdates: Story = {
  render: () => (
    <PerfScenario
      name="DepthChart: 60 book updates, 25 levels"
      steps={UPDATES}
      render={(step) => (
        <div className="w-[360px]">
          <DepthChart bids={feed[step].bids} asks={feed[step].asks} dimensions={dimensions} />
        </div>
      )}
    />
  ),
};
