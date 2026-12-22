import { TourShell } from '@/components/tour/tour-shell';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Stackr tour: a sample two-asset portfolio',
  description:
    'A guided sample portfolio with fixed example prices. Nothing here reads a real wallet, sends a request about an address or moves funds.',
  alternates: { canonical: '/demo' },
  robots: { index: false, follow: true },
};

export default function TourLayout({ children }: { children: React.ReactNode }) {
  return <TourShell>{children}</TourShell>;
}
