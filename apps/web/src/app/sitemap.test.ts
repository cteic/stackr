import { describe, expect, it } from 'vitest';

import sitemap from './sitemap';

/**
 * The SEO metadata routes are static data, so the tests pin the contract that
 * matters: every sitemap entry is a canonical stackr.ie URL, the machine-facing
 * and unbounded routes stay out, and robots points crawlers at the sitemap
 * while keeping them off /api/.
 */
describe('sitemap', () => {
  const entries = sitemap();
  const urls = entries.map((entry) => entry.url);

  it('lists the public static routes on the canonical origin', () => {
    expect(urls).toContain('https://stackr.ie/');
    expect(urls).toContain('https://stackr.ie/market');
    expect(urls).toContain('https://stackr.ie/trade');
    expect(urls).toContain('https://stackr.ie/holdings');
    expect(urls).toContain('https://stackr.ie/collectibles');
    expect(urls).toContain('https://stackr.ie/wallet/add');
    expect(urls).toContain('https://stackr.ie/privacy');
    expect(urls).toContain('https://stackr.ie/terms');
    expect(urls).toContain('https://stackr.ie/support');
    urls.forEach((url) => expect(url).toMatch(/^https:\/\/stackr\.ie\//));
  });

  it('excludes api, labs, the /charts redirect, and address-keyed wallet routes', () => {
    urls.forEach((url) => {
      expect(url).not.toContain('/api');
      expect(url).not.toContain('/labs');
      expect(url).not.toContain('/charts');
      expect(url).not.toContain('/wallet/view');
    });
    expect(urls.filter((url) => url.includes('/wallet/'))).toEqual([
      'https://stackr.ie/wallet/add',
    ]);
  });

  it('lists the wallet list and the activity page', () => {
    expect(urls).toContain('https://stackr.ie/wallets');
    expect(urls).toContain('https://stackr.ie/activity');
  });

  it('lists the Agent page and leaves the machine endpoint out', () => {
    expect(urls).toContain('https://stackr.ie/agent');
    expect(urls).not.toContain('https://stackr.ie/mcp');
  });

  it('omits the routes that are noindexed in their route metadata', () => {
    ['/settings', '/account', '/login', '/auth/callback'].forEach((route) => {
      expect(urls).not.toContain(`https://stackr.ie${route}`);
    });
  });

  it('stamps every entry with one shared build timestamp', () => {
    entries.forEach((entry) => expect(entry.lastModified).toBeInstanceOf(Date));
    const stamps = new Set(entries.map((entry) => String(entry.lastModified)));
    expect(stamps.size).toBe(1);
  });

  it('ranks the dashboard above the inner pages', () => {
    const [home] = entries.filter((entry) => entry.url === 'https://stackr.ie/');
    expect(home?.priority).toBe(1);
  });
});
