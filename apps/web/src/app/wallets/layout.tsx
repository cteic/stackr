import { pageMetadata } from '@/lib/page-metadata';
import type { Metadata } from 'next';

/**
 * `/wallets` is a client-rendered page, so its metadata lives in this layout.
 * The page lists addresses held in this browser only, so a crawler sees the
 * empty state.
 */
export const metadata: Metadata = pageMetadata({
  title: 'Wallets: Watch-Only and Connected Addresses | Stackr',
  description:
    'Every address Stackr is reading for you in one list, with watch-only and connected wallets told apart in words. Public addresses only: no keys, no custody.',
  path: '/wallets',
});

export default function WalletsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
