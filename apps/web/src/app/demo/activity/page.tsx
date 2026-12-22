'use client';

import { Coin, PageHead, Panel, Segmented } from '@/components/tour/tour-ui';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useTourView } from '@/lib/tour/use-tour-market';
import { useAtom } from 'jotai';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';

export default function TourActivityPage() {
  const [state, dispatch] = useAtom(tourStateAtom);
  const view = useTourView();

  return (
    <>
      <PageHead eyebrow="Activity / Local sample" title="Activity">
        <Segmented
          label="Direction"
          value={state.filter}
          onChange={(filter) => dispatch({ type: 'filter/set', filter })}
          options={[
            { value: 'all', label: 'All' },
            { value: 'in', label: 'In' },
            { value: 'out', label: 'Out' },
          ]}
        />
      </PageHead>
      <Panel accent label="Events">
        {view.activity.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">No events match this filter.</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="tour-activity">
            {view.activity.map((row) => (
              <li key={row.id} className="flex items-center gap-4 py-4">
                <Coin asset={row.asset} />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-bold">
                    {row.direction === 'in' ? (
                      <ArrowDownLeft aria-hidden className="h-4 w-4 text-success" />
                    ) : (
                      <ArrowUpRight aria-hidden className="h-4 w-4 text-destructive" />
                    )}
                    {row.title}
                    {row.simulated && (
                      <span className="border border-warning/50 px-1.5 py-0.5 font-mono text-[11px] font-normal text-warning">
                        Simulated deposit
                      </span>
                    )}
                  </span>
                  <span className="block font-mono text-sm text-muted-foreground">
                    {row.asset === 'btc' ? 'Bitcoin' : 'Stacks'} · {row.when}
                  </span>
                </span>
                <span className="ml-auto min-w-0 text-right">
                  <span className="afterlight-amount block">{row.amount}</span>
                  <span className="afterlight-amount block text-sm text-muted-foreground">
                    {row.fiat}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 font-mono text-xs text-muted-foreground">
          Sample events held in this tab. Newest first. Times are relative to the sample.
        </p>
      </Panel>
    </>
  );
}
