'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@stackr/ui';

/**
 * The explain box and its WebAssembly loader load as their own client chunk,
 * only on this route. The decoder itself is fetched after mount, and only
 * when its files are on the site.
 */
export const ExplainLoader = dynamic(
  () => import('./explain-box').then(module => module.ExplainBox),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-col gap-3">
        <Skeleton width="40%" height={28} />
        <Skeleton width="100%" height={112} />
      </div>
    ),
  },
);
