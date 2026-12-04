import { Orderbook } from '@/components/orderbook';
import type { Meta, StoryObj } from '@storybook/react-vite';

import { orderBookFeed } from './fixtures';
import { PerfScenario } from './perf-scenario';

// The /market order book: 15 rows per side shown from a 25-level book.
const UPDATES = 60;
const feed = orderBookFeed(UPDATES + 1);
const ROWS = 30;

function hoverRow(root: HTMLElement, step: number) {
  const rows = root.querySelectorAll('.cursor-pointer');
  const next = rows[step - 1];
  const previous = step > 1 ? rows[step - 2] : null;
  if (!next) return;
  // React derives mouseenter and mouseleave from mouseout and mouseover.
  if (previous) {
    previous.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: next }));
  } else {
    next.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: null }));
  }
}

const meta = {
  title: 'Perf/Orderbook',
  tags: ['perf'],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const BookUpdates: Story = {
  render: () => (
    <PerfScenario
      name="Orderbook: 60 book updates, 30 rows"
      steps={UPDATES}
      render={(step) => (
        <div className="w-[360px]">
          <Orderbook orderbook={feed[step]} />
        </div>
      )}
    />
  ),
};

export const Hover: Story = {
  render: () => (
    <PerfScenario
      name="Orderbook: pointer over each of 30 rows"
      steps={ROWS}
      render={() => (
        <div className="w-[360px]">
          <Orderbook orderbook={feed[0]} />
        </div>
      )}
      interact={hoverRow}
    />
  ),
};
