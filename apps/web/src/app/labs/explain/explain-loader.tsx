'use client';

import { Skeleton } from '@stackr/ui';
import dynamic from 'next/dynamic';

export const ExplainLoader = dynamic(
  () => import('./explain-box').then((module) => module.ExplainBox),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-col gap-3">
        <Skeleton width="40%" height={28} />
        <Skeleton width="100%" height={112} />
      </div>
    ),
  }
);
