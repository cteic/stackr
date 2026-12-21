import { describe, expect, describe as feature, it, it as scenario } from 'vitest';

import { bdd } from './bdd';
import { activeNavHref, isNavLinkActive, NAV_LINK_CLASS } from './nav-active';
import {
  ALL_NAV_ROUTES,
  BAR_NAV_ROUTES,
  MORE_NAV_ROUTES,
  NAV_ROUTES,
  type NavRoute,
} from './nav-routes';

const { given, then } = bdd;

describe('isNavLinkActive', () => {
  it('matches the exact route', () => {
    expect(isNavLinkActive('/holdings', '/holdings')).toBe(true);
  });

  it('matches a nested route beneath it', () => {
    expect(isNavLinkActive('/holdings/add', '/holdings')).toBe(true);
  });

  it('does not match a sibling route with a shared prefix', () => {
    expect(isNavLinkActive('/holdings-export', '/holdings')).toBe(false);
  });

  it('does not match an unrelated route', () => {
    expect(isNavLinkActive('/market', '/holdings')).toBe(false);
  });

  it('treats a null pathname (no router context) as inactive', () => {
    expect(isNavLinkActive(null, '/holdings')).toBe(false);
  });
});

describe('NAV_LINK_CLASS', () => {
  it('gives both active and inactive states a visible keyboard focus ring', () => {
    expect(NAV_LINK_CLASS(true)).toContain('focus-visible:ring-2');
    expect(NAV_LINK_CLASS(false)).toContain('focus-visible:ring-2');
  });
});

const SAMPLE_ROUTES: NavRoute[] = [
  { href: '/wallet/add', label: 'Add Wallet', placement: 'bar' },
  { href: '/wallets', label: 'Wallets', placement: 'bar', aliases: ['/wallet'] },
  { href: '/activity', label: 'Activity', placement: 'bar', aliases: ['/tx'] },
  { href: '/settings', label: 'Settings', placement: 'more' },
];

feature('one current destination', () => {
  scenario('a nested path with no entry of its own marks the route that claims it', () => {
    then('an alias and anything beneath it mark the parent', () => {
      expect(activeNavHref('/wallet/btc/bc1qsample', SAMPLE_ROUTES)).toBe('/wallets');
      expect(activeNavHref('/tx/btc/540dc188', SAMPLE_ROUTES)).toBe('/activity');
      expect(activeNavHref('/wallets', SAMPLE_ROUTES)).toBe('/wallets');
    });
  });

  scenario('the longest claim wins when two routes claim a path', () => {
    then('a route of its own beats a shorter alias', () =>
      expect(activeNavHref('/wallet/add', SAMPLE_ROUTES)).toBe('/wallet/add')
    );
  });

  scenario('a wallet detail page belongs to Wallets in the real list', () => {
    then('the nested address route marks Wallets', () =>
      expect(activeNavHref('/wallet/btc/bc1qsample')).toBe('/wallets')
    );
    then('adding a wallet stays its own destination', () =>
      expect(activeNavHref('/wallet/add')).toBe('/wallet/add')
    );
  });

  scenario('a transaction page belongs to Activity in the real list', () => {
    then('the nested transaction route marks Activity', () =>
      expect(activeNavHref('/tx/btc/540dc188')).toBe('/activity')
    );
  });

  scenario('a nested holdings page belongs to Holdings', () => {
    then('the parent is marked', () => expect(activeNavHref('/holdings/add')).toBe('/holdings'));
  });

  scenario('the old charts path belongs to Markets', () => {
    then('the alias marks Markets', () => expect(activeNavHref('/charts')).toBe('/market'));
  });

  scenario('pages outside the navigation mark nothing', () => {
    then('the dashboard, labs, the tour and a missing router are all unclaimed', () => {
      expect(activeNavHref('/')).toBeNull();
      expect(activeNavHref('/labs/explain')).toBeNull();
      expect(activeNavHref('/demo/wallets')).toBeNull();
      expect(activeNavHref('/holdingsx')).toBeNull();
      expect(activeNavHref(null)).toBeNull();
    });
  });

  scenario('no path can mark two destinations', () => {
    const paths = given('every route, every alias and a nested page under each', () =>
      ALL_NAV_ROUTES.flatMap((route) =>
        [route.href, ...(route.aliases ?? [])].flatMap((claim) => [claim, `${claim}/nested/page`])
      )
    );
    then('each resolves to exactly one known destination', () => {
      for (const path of paths) {
        const active = activeNavHref(path);
        expect(ALL_NAV_ROUTES.filter((route) => route.href === active)).toHaveLength(1);
      }
    });
  });
});

feature('the route list', () => {
  scenario('every destination that was reachable before is still listed', () => {
    then('the earlier labels are all present', () => {
      const labels = ALL_NAV_ROUTES.map((route) => route.label);
      for (const label of [
        'Holdings',
        'Markets',
        'Trade',
        'Stock-to-flow',
        'Collectibles',
        'Account',
        'Settings',
        'Add Wallet',
      ]) {
        expect(labels).toContain(label);
      }
    });
  });

  scenario('the wallet list and the activity page are in the bar', () => {
    then('both are listed', () => {
      const hrefs = BAR_NAV_ROUTES.map((route) => route.href);
      expect(hrefs).toEqual(expect.arrayContaining(['/wallets', '/activity']));
    });
  });

  scenario('the Agent page is in the bar and the machine endpoint is not a destination', () => {
    then('Agent is listed and marks itself', () => {
      expect(BAR_NAV_ROUTES.map((route) => route.href)).toContain('/agent');
      expect(activeNavHref('/agent')).toBe('/agent');
    });
    then('no navigation entry points at /mcp', () => {
      expect(ALL_NAV_ROUTES.map((route) => route.href)).not.toContain('/mcp');
      expect(activeNavHref('/mcp')).toBeNull();
    });
  });

  scenario('each destination sits in exactly one place and has a unique path', () => {
    then('the bar and the More menu together are the whole list', () => {
      expect(BAR_NAV_ROUTES.length + MORE_NAV_ROUTES.length).toBe(NAV_ROUTES.length);
      expect(MORE_NAV_ROUTES.length).toBeGreaterThan(0);
    });
    then('no path or label repeats', () => {
      expect(new Set(ALL_NAV_ROUTES.map((route) => route.href)).size).toBe(ALL_NAV_ROUTES.length);
      expect(new Set(ALL_NAV_ROUTES.map((route) => route.label)).size).toBe(ALL_NAV_ROUTES.length);
    });
  });
});
