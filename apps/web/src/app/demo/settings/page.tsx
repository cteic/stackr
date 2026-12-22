'use client';

import { CutButton, OUTLINE_CLASS, PageHead, Panel, Segmented } from '@/components/tour/tour-ui';
import { tourStateAtom } from '@/lib/tour/tour-store';
import { useAtom } from 'jotai';
import Link from 'next/link';

export default function TourSettingsPage() {
  const [state, dispatch] = useAtom(tourStateAtom);

  return (
    <>
      <PageHead eyebrow="Settings / This tour only" title="Settings" />
      <Panel accent label="Display">
        <h2 className="text-xl font-bold">Display</h2>
        <div className="mt-4 flex flex-col divide-y divide-border border-y border-border">
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="font-bold">Bitcoin unit</p>
              <p className="text-sm text-muted-foreground">Applies to Bitcoin amounts only.</p>
            </div>
            <Segmented
              label="Bitcoin unit"
              value={state.unit}
              onChange={(unit) => dispatch({ type: 'unit/set', unit })}
              options={[
                { value: 'btc', label: 'BTC' },
                { value: 'sats', label: 'sats' },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <p className="font-bold">Balances</p>
              <p className="text-sm text-muted-foreground">Same switch as the eye in the header.</p>
            </div>
            <Segmented
              label="Balances"
              value={state.masked ? 'hidden' : 'shown'}
              onChange={(next) => {
                if ((next === 'hidden') !== state.masked) dispatch({ type: 'mask/toggle' });
              }}
              options={[
                { value: 'shown', label: 'Shown' },
                { value: 'hidden', label: 'Hidden' },
              ]}
            />
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          These choices live in this tab and reset when you reload or exit. They do not change your
          saved Stackr settings, theme, wallets or holdings.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <CutButton onClick={() => dispatch({ type: 'reset' })}>Reset the tour</CutButton>
          <Link
            href="/settings"
            className={OUTLINE_CLASS}
            onClick={() => dispatch({ type: 'reset' })}
          >
            Open real settings
          </Link>
        </div>
      </Panel>
    </>
  );
}
