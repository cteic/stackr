import { pageMetadata } from '@/lib/page-metadata';
import type { Metadata } from 'next';

/**
 * `/trade` is a client-rendered page, so its metadata lives in this layout.
 * Without it the route inherits the root layout's canonical URL and tells a
 * crawler it is a copy of the home page.
 */
export const metadata: Metadata = pageMetadata({
  title: 'Trade: Hyperliquid Perps | Stackr',
  description:
    'Hyperliquid perpetual markets with a live order book and candles. Paper mode is the default and is simulated: no real funds.',
  path: '/trade',
});

export default function TradeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
