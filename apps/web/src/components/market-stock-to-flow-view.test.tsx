import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { StockToFlowBody } from './market-stock-to-flow-view';

const DAY_MS = 86_400_000;

beforeAll(() => {
  // jsdom has no ResizeObserver, which the charts use to track their width.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
});

afterEach(cleanup);

describe('StockToFlowBody', () => {
  const idle = { isLoading: false, isError: false, onRetry: () => undefined };
  const history = Array.from({ length: 400 }, (_, i) => ({
    timestamp: Date.UTC(2015, 0, 1) + i * 7 * DAY_MS,
    price: 250 * 1.012 ** i,
  }));

  it('draws the price and the dashed model line', () => {
    const { container } = render(<StockToFlowBody {...idle} history={history} />);
    expect(container.querySelector('[data-series="price"]')).not.toBeNull();
    expect(
      container.querySelector('[data-series="model"]')?.getAttribute('stroke-dasharray')
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: /stock-to-flow model/ })).toBeTruthy();
  });

  it('says so when there is no history', () => {
    render(<StockToFlowBody {...idle} history={[]} />);
    expect(screen.getByText('No price history available.')).toBeTruthy();
  });

  it('offers a retry when the read fails', () => {
    const onRetry = vi.fn();
    render(<StockToFlowBody {...idle} isError onRetry={onRetry} history={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
