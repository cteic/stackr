import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerfScenario } from './perf-scenario';

const renderStep = (step: number) => <div>{step}</div>;

describe('PerfScenario completion', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout'] });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    delete document.body.dataset.perfDone;
    delete window.__perfResult;
  });

  it('clears stale completion on start and clears its own result on unmount', async () => {
    document.body.dataset.perfDone = 'true';
    window.__perfResult = { scenario: 'stale', steps: 0, commits: [] };

    const { unmount } = render(<PerfScenario name="current" steps={0} render={renderStep} />);
    expect(document.body.dataset.perfDone).toBeUndefined();
    expect(window.__perfResult).toBeUndefined();

    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(document.body.dataset.perfDone).toBe('true');
    expect(window.__perfResult?.scenario).toBe('current');

    unmount();
    expect(document.body.dataset.perfDone).toBeUndefined();
    expect(window.__perfResult).toBeUndefined();
  });

  it('keeps a superseded run from publishing or clearing the current result', async () => {
    const older = render(<PerfScenario name="older" steps={1} render={renderStep} />);
    render(<PerfScenario name="current" steps={0} render={renderStep} />);

    await act(async () => {
      await vi.runAllTimersAsync();
    });
    expect(window.__perfResult?.scenario).toBe('current');

    older.unmount();
    expect(document.body.dataset.perfDone).toBe('true');
    expect(window.__perfResult?.scenario).toBe('current');
  });
});
