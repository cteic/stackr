import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { PerfScenario } from './perf-scenario';

afterEach(() => {
  delete window.__perfResult;
  delete document.body.dataset.perfDone;
});

describe('PerfScenario', () => {
  it('publishes its own result when the last step settles', async () => {
    render(<PerfScenario name="counter" steps={2} render={(step) => <span>{step}</span>} />);

    await waitFor(() => expect(document.body.dataset.perfDone).toBe('true'));
    expect(window.__perfResult?.scenario).toBe('counter');
    expect(window.__perfResult?.steps).toBe(2);
  });

  it('clears an earlier scenario result while a new one runs', async () => {
    window.__perfResult = { scenario: 'earlier', steps: 1, commits: [] };
    document.body.dataset.perfDone = 'true';

    render(<PerfScenario name="later" steps={2} render={(step) => <span>{step}</span>} />);

    expect(document.body.dataset.perfDone).toBeUndefined();
    expect(window.__perfResult).toBeUndefined();
    await waitFor(() => expect(window.__perfResult?.scenario).toBe('later'));
  });

  it('clears its result when it unmounts', async () => {
    const { unmount } = render(
      <PerfScenario name="gone" steps={1} render={(step) => <span>{step}</span>} />
    );
    await waitFor(() => expect(document.body.dataset.perfDone).toBe('true'));

    act(() => unmount());

    expect(document.body.dataset.perfDone).toBeUndefined();
    expect(window.__perfResult).toBeUndefined();
  });
});
