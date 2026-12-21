'use client';

import { MotionRoot } from '@/components/motion-root';
import { ThemeProvider } from '@/components/theme-provider';
import { LazyWalletLayer } from '@/components/wallet-layer-loader';
import { ActivityControllerProvider } from '@/lib/controllers/activity-controller-provider';
import { PostHogPageview, PostHogProvider } from '@/lib/posthog-provider';
import { TooltipProvider } from '@stackr/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: true,
          },
        },
      })
  );

  return (
    <ThemeProvider>
      <MotionRoot />
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={300}>
          <PostHogProvider>
            <PostHogPageview />
            <ActivityControllerProvider>{children}</ActivityControllerProvider>
          </PostHogProvider>
          <LazyWalletLayer />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
