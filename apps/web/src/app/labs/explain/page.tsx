'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@stackr/ui';

/**
 * The explain box and its WebAssembly loader load as their own client chunk,
 * only on this route. The 10 MB decoder itself is fetched after mount, and
 * only when its manifest is present.
 */
const ExplainBox = dynamic(() => import('./explain-box').then(module => module.ExplainBox), {
  ssr: false,
  loading: () => (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 px-4 py-6">
      <Skeleton width="40%" height={28} />
      <Skeleton width="100%" height={112} />
    </div>
  ),
});

export default function ExplainPage() {
  return <ExplainBox />;
}
