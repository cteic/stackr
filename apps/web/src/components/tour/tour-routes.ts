import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  CandlestickChart,
  FlaskConical,
  LayoutGrid,
  ScanEye,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';

export interface TourRoute {
  href: string;
  label: string;
  icon: LucideIcon;
  group: 'workspace' | 'tools';
  /** Shown in the phone tab bar; the rest sit under More. */
  tab: boolean;
}

export const TOUR_ROUTES: readonly TourRoute[] = [
  { href: '/demo', label: 'Portfolio', icon: LayoutGrid, group: 'workspace', tab: true },
  { href: '/demo/wallets', label: 'Wallets', icon: Wallet, group: 'workspace', tab: true },
  {
    href: '/demo/markets',
    label: 'Markets',
    icon: CandlestickChart,
    group: 'workspace',
    tab: true,
  },
  { href: '/demo/activity', label: 'Activity', icon: Activity, group: 'workspace', tab: false },
  { href: '/demo/agent', label: 'Agent', icon: ScanEye, group: 'tools', tab: true },
  { href: '/demo/labs', label: 'Labs', icon: FlaskConical, group: 'tools', tab: false },
  {
    href: '/demo/settings',
    label: 'Settings',
    icon: SlidersHorizontal,
    group: 'tools',
    tab: false,
  },
];

/** Exactly one tour destination is current: the longest route the path sits under. */
export function activeTourHref(pathname: string | null): string {
  if (pathname === null) return '/demo';
  const match = TOUR_ROUTES.filter(
    (route) =>
      route.href !== '/demo' && (pathname === route.href || pathname.startsWith(`${route.href}/`))
  ).sort((a, b) => b.href.length - a.href.length)[0];
  return match?.href ?? '/demo';
}
