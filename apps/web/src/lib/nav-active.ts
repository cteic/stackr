import { ALL_NAV_ROUTES, type NavRoute } from './nav-routes';

/** A nav link is "active" for its own route and any nested route beneath it. */
export function isNavLinkActive(pathname: string | null, href: string): boolean {
  return pathname !== null && (pathname === href || pathname.startsWith(`${href}/`));
}

/**
 * The single destination a path belongs to, or null when it belongs to none.
 *
 * Each route claims its own path and its aliases. When more than one claims
 * the path, the longest claim wins: `/wallet/add` is Add Wallet although
 * `/wallet` is an alias of Wallets. One answer means one current item.
 */
export function activeNavHref(
  pathname: string | null,
  routes: readonly NavRoute[] = ALL_NAV_ROUTES
): string | null {
  let best: { href: string; length: number } | null = null;
  for (const route of routes) {
    for (const claim of [route.href, ...(route.aliases ?? [])]) {
      if (!isNavLinkActive(pathname, claim)) continue;
      if (best === null || claim.length > best.length) {
        best = { href: route.href, length: claim.length };
      }
    }
  }
  return best === null ? null : best.href;
}

export const NAV_LINK_FOCUS_CLASS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** Shared class string for a top-level nav link, given its active state. */
export function NAV_LINK_CLASS(active: boolean): string {
  return active
    ? `border-b border-foreground py-1 text-xs font-medium uppercase tracking-widest text-foreground transition-colors ${NAV_LINK_FOCUS_CLASS}`
    : `border-b border-transparent py-1 text-xs font-medium uppercase tracking-widest text-muted-foreground transition-colors hover:text-foreground ${NAV_LINK_FOCUS_CLASS}`;
}
