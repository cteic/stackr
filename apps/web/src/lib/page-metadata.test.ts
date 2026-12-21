import { describe, expect, it } from 'vitest';

import { alt, size } from '../app/opengraph-image';
import { pageMetadata, SHARE_IMAGE } from './page-metadata';

describe('pageMetadata', () => {
  const metadata = pageMetadata({
    title: 'Holdings | Stackr',
    description: 'Cash, stocks and gold beside your wallets.',
    path: '/holdings',
  });

  it('points the canonical URL and the Open Graph URL at the same page', () => {
    expect(metadata.alternates?.canonical).toBe('/holdings');
    expect(metadata.openGraph?.url).toBe('/holdings');
  });

  it('gives the link preview the page title and description, not the home page ones', () => {
    expect(metadata.openGraph?.title).toBe('Holdings | Stackr');
    expect(metadata.openGraph?.description).toBe('Cash, stocks and gold beside your wallets.');
    expect(metadata.twitter?.title).toBe('Holdings | Stackr');
    expect(metadata.twitter?.description).toBe('Cash, stocks and gold beside your wallets.');
  });

  it('names the share image, which a page-level openGraph block would otherwise drop', () => {
    expect(metadata.openGraph?.images).toEqual([SHARE_IMAGE]);
    expect(metadata.twitter?.images).toEqual([SHARE_IMAGE]);
  });

  it('describes the share image the way the image route does', () => {
    expect(SHARE_IMAGE.alt).toBe(alt);
    expect({ width: SHARE_IMAGE.width, height: SHARE_IMAGE.height }).toEqual(size);
  });

  it('keeps the site name on the preview', () => {
    expect(metadata.openGraph?.siteName).toBe('Stackr');
  });
});
