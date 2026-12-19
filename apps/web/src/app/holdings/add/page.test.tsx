import type * as ServicesModule from '@stackr/services';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import AddHoldingPage from './page';

const search = vi.hoisted(() => ({ calls: 0 }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/narrow-page', () => ({
  NarrowPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock('@stackr/queries', () => ({ useStockSearch: () => ({ data: undefined }) }));
vi.mock('@stackr/services', async (importOriginal) => {
  const actual = await importOriginal<typeof ServicesModule>();
  return {
    ...actual,
    searchKrakenTokenizedAssets: (query: string) => {
      search.calls += 1;
      return actual.searchKrakenTokenizedAssets(query);
    },
  };
});

afterEach(() => cleanup());

it('does not repeat the tokenized asset search when nothing about the query changed', () => {
  const { rerender } = render(<AddHoldingPage />);
  const afterFirstRender = search.calls;
  rerender(<AddHoldingPage />);
  rerender(<AddHoldingPage />);
  expect(search.calls).toBe(afterFirstRender);
});
