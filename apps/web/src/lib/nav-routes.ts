/**
 * The one list of destinations the header and the phone menu both draw from.
 *
 * `placement` says where a destination sits on a wide screen: in the bar, or
 * in the labelled More menu. A narrow screen shows the same list in one menu.
 * `aliases` are path prefixes with no nav entry of their own that still
 * belong to a destination, so a wallet detail page marks Wallets and a
 * transaction page marks Activity.
 */
export interface NavRoute {
  href: string;
  label: string;
  placement: 'bar' | 'more';
  aliases?: readonly string[];
}

/** The call to action beside the bar. It is a destination too, so it can be current. */
export const ADD_WALLET_ROUTE: NavRoute = {
  href: '/wallet/add',
  label: 'Add Wallet',
  placement: 'bar',
};

export const NAV_ROUTES: readonly NavRoute[] = [
  { href: '/wallets', label: 'Wallets', placement: 'bar', aliases: ['/wallet'] },
  { href: '/holdings', label: 'Holdings', placement: 'bar' },
  { href: '/market', label: 'Markets', placement: 'bar', aliases: ['/charts'] },
  { href: '/activity', label: 'Activity', placement: 'bar', aliases: ['/tx'] },
  { href: '/trade', label: 'Trade', placement: 'bar' },
  { href: '/collectibles', label: 'Collectibles', placement: 'bar' },
  { href: '/agent', label: 'Agent', placement: 'bar' },
  { href: '/stock-to-flow', label: 'Stock-to-flow', placement: 'more' },
  { href: '/buy', label: 'Buy', placement: 'more' },
  { href: '/account', label: 'Account', placement: 'more' },
  { href: '/settings', label: 'Settings', placement: 'more' },
];

export const BAR_NAV_ROUTES = NAV_ROUTES.filter((route) => route.placement === 'bar');
export const MORE_NAV_ROUTES = NAV_ROUTES.filter((route) => route.placement === 'more');

/** Every destination a navigation can mark as current. */
export const ALL_NAV_ROUTES: readonly NavRoute[] = [ADD_WALLET_ROUTE, ...NAV_ROUTES];
