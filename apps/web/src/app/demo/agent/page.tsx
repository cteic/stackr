'use client';

import { Eyebrow, PageHead, Panel } from '@/components/tour/tour-ui';
import { TOUR_PROMPTS, TOUR_QUESTIONS } from '@/lib/tour/tour-model';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useTourView } from '@/lib/tour/use-tour-market';
import { cn } from '@stackr/ui';
import { useAtom } from 'jotai';

const SOURCE_LABEL = {
  'wallet-read': 'Sample wallet reads',
  'local-activity': 'Local activity list',
  'sample-book': 'Sample order book',
  'live-book': 'Live order book',
} as const;

export default function TourAgentPage() {
  const [state, dispatch] = useAtom(tourStateAtom);
  const { answer } = useTourView({ book: state.question === 'spread' });

  return (
    <>
      <PageHead eyebrow="Agent / Read only" title="Agent" />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <Panel label="Questions">
          <h2 className="mb-3 text-lg font-bold">Ask about the sample</h2>
          <div role="group" aria-label="Sample questions" className="flex flex-col gap-2">
            {TOUR_QUESTIONS.map((question) => {
              const active = state.question === question;
              return (
                <button
                  key={question}
                  type="button"
                  aria-pressed={active}
                  onClick={() => dispatch({ type: 'question/set', question })}
                  className={cn(
                    'afterlight-control min-h-12 cursor-pointer border px-4 text-left text-sm font-bold transition-colors duration-150',
                    active
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border text-foreground hover:bg-secondary'
                  )}
                >
                  {TOUR_PROMPTS[question]}
                </button>
              );
            })}
          </div>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            These replies are worked out in this tab from the sample balances and public market
            data. No model is called, no wallet is read and no address is sent. The agent can read.
            It cannot move funds, sign or pay.
          </p>
        </Panel>
        <Panel accent label="Answer">
          <Eyebrow>{answer.prompt}</Eyebrow>
          <p className="mt-3 text-lg leading-relaxed" data-testid="tour-answer" aria-live="polite">
            {answer.text}
          </p>
          <p className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="border border-border px-2 py-1 font-mono text-xs text-foreground">
              Source: {SOURCE_LABEL[answer.source]}
            </span>
            {answer.basis}
          </p>
          <details className="mt-5 border-t border-border pt-4">
            <summary className="afterlight-control cursor-pointer py-2 text-sm font-bold">
              {answer.inspectLabel}
            </summary>
            <pre className="mt-2 overflow-x-auto bg-background p-4 font-mono text-xs leading-relaxed text-secondary-foreground">
              {answer.payload}
            </pre>
            <p className="mt-2 font-mono text-xs text-muted-foreground">
              Example shape only. The live read tool takes one public address at a time.
            </p>
          </details>
        </Panel>
      </div>
    </>
  );
}
