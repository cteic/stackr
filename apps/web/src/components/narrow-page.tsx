'use client';

import { Header } from '@/components/header';
import type { ReactNode } from 'react';

/**
 * Shared shell for narrow, single-column utility pages (settings, login,
 * account, add wallet, add holding, auth callback).
 *
 * `align="center"` (default) suits one-shot forms (login, add wallet/holding,
 * auth callback): short, fixed-height content that would otherwise look
 * stranded at the top with a dead gap above the footer.
 *
 * `align="top"` is for primary-nav destinations (settings, account): their
 * content length varies with state (signed in/out, subscription count), and
 * they sit in the same tab bar as the top-anchored Holdings/Markets/
 * Collectibles pages, so the title must anchor to the same spot or switching
 * tabs reads as a layout jump.
 */
export function NarrowPage({
  children,
  align = 'center',
}: {
  children: ReactNode;
  align?: 'top' | 'center';
}) {
  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <main
        className={`flex flex-1 flex-col ${align === 'center' ? 'mx-auto w-full max-w-lg justify-center px-4 py-6' : 'page-shell'}`}
      >
        {children}
      </main>
    </div>
  );
}
