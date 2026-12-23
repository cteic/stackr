import type { Metadata } from 'next';

/**
 * Utility surface: it frames a third-party checkout for the visitor's own
 * addresses, so it is kept out of search indexes and answer engines.
 */
export const metadata: Metadata = {
  title: 'Buy crypto | Stackr',
  description:
    'Buy crypto with card or bank transfer through Swapped, delivered to an address you already track in Stackr.',
  // No canonical either: the root layout's self-referencing `/` would otherwise
  // be inherited here, telling a crawler this page *is* the homepage.
  alternates: { canonical: null },
  robots: { index: false, follow: false },
};

export default function BuyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
