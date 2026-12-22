import { pageMetadata } from '@/lib/page-metadata';
import type { Metadata } from 'next';

/**
 * `/activity` is a client-rendered page, so its metadata lives in this layout.
 * The list comes from addresses held in this browser only, so a crawler sees
 * the empty state.
 */
export const metadata: Metadata = pageMetadata({
  title: 'Activity: Transfers Across Your Wallets | Stackr',
  description:
    'Incoming and outgoing transfers across the Bitcoin, Stacks, Ethereum, Solana and Sui addresses you watch, in one list with pending and unknown entries marked.',
  path: '/activity',
});

export default function ActivityLayout({ children }: { children: React.ReactNode }) {
  return children;
}
