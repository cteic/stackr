import { Profiler, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Runs one render-performance scenario inside a React <Profiler>.
 *
 * Step 0 is the mount. Each later step either re-renders the subject with new
 * props (`render(step)`) or fires a DOM event at it (`interact`). The harness
 * waits two frames between steps so every update commits on its own. When the
 * last step settles it publishes the commits on `window.__perfResult` and sets
 * `data-perf-done` on <body>, which is what scripts/measure-render.mjs reads.
 */

export interface PerfCommit {
  step: number;
  phase: 'mount' | 'update' | 'nested-update';
  actualDuration: number;
  baseDuration: number;
}

export interface PerfResult {
  scenario: string;
  steps: number;
  commits: PerfCommit[];
}

declare global {
  interface Window {
    __perfResult?: PerfResult;
  }
}

export interface PerfScenarioProps {
  name: string;
  steps: number;
  render: (step: number) => ReactNode;
  interact?: (root: HTMLElement, step: number) => void;
}

function nextFrame(): Promise<void> {
  return new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

async function settle(): Promise<void> {
  await nextFrame();
  await nextFrame();
}

// The preview has one completion signal, shared by all scenario instances.
let currentRun: symbol | undefined;

function clearCompletion() {
  delete document.body.dataset.perfDone;
  delete window.__perfResult;
}

export function PerfScenario({ name, steps, render, interact }: PerfScenarioProps) {
  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  const commits = useRef<PerfCommit[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  // Read through refs so the run effect starts once, on mount, and never again.
  const interactRef = useRef(interact);

  useEffect(() => {
    const owner = Symbol();
    currentRun = owner;
    clearCompletion();

    async function run() {
      await settle();
      for (let next = 1; next <= steps && currentRun === owner; next++) {
        stepRef.current = next;
        const root = rootRef.current;
        const act = interactRef.current;
        if (act && root) {
          act(root, next);
        } else {
          setStep(next);
        }
        await settle();
      }
      if (currentRun !== owner) return;
      window.__perfResult = { scenario: name, steps, commits: commits.current };
      document.body.dataset.perfDone = 'true';
    }
    void run();
    return () => {
      if (currentRun !== owner) return;
      currentRun = undefined;
      clearCompletion();
    };
  }, [name, steps]);

  return (
    <div ref={rootRef}>
      <Profiler
        id={name}
        onRender={(_id, phase, actualDuration, baseDuration) => {
          commits.current.push({ step: stepRef.current, phase, actualDuration, baseDuration });
        }}
      >
        {render(step)}
      </Profiler>
    </div>
  );
}
