'use client';

import { HoldingRows } from '@/components/tour/holding-rows';
import { OUTLINE_CLASS, PageHead, Panel } from '@/components/tour/tour-ui';
import { tourViewAtom } from '@/lib/tour/tour-store';
import { useAtomValue } from 'jotai';
import Link from 'next/link';

export default function TourWalletsPage() {
  const view = useAtomValue(tourViewAtom);
  return (
    <>
      <PageHead eyebrow="Wallets / Watch only" title="Wallets" />
      <Panel accent label="Sample wallets">
        <p className="mb-4 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Two sample wallets, one per chain. Both are watch-only: Stackr reads a public address and
          never holds a key. These addresses are placeholders and nothing is looked up.
        </p>
        <HoldingRows holdings={view.holdings} />
      </Panel>
      <Panel className="mt-5" label="Watch your own wallet">
        <h2 className="text-xl font-bold">Watch your own wallet</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Adding a real address leaves the tour. A public lookup shares that address with the data
          provider for its chain, and the form says which one before you confirm.
        </p>
        <Link href="/wallet/add" className={`${OUTLINE_CLASS} mt-4`}>
          Watch a wallet
        </Link>
      </Panel>
    </>
  );
}
