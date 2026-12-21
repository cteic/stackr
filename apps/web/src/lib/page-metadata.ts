import { SITE_NAME } from '@/lib/site';
import type { Metadata } from 'next';

export interface PageMetadataInput {
  /** The full `<title>`, including the site name. */
  title: string;
  description: string;
  /** Site-relative path of the page, e.g. `/holdings`. Resolved against `metadataBase`. */
  path: string;
}

/**
 * Metadata for one public, indexable route.
 *
 * Next replaces a parent's `openGraph` and `twitter` objects wholesale instead
 * of merging them field by field, so a route that sets only `title` and
 * `description` still shares the root layout's `og:url`, `og:title` and
 * `og:description`. Every public page then looks like the home page to a link
 * preview or an answer engine. Building the three blocks from one input keeps
 * the canonical URL, the Open Graph URL and the card text in step.
 *
 * The share image is named here for the same reason. `app/opengraph-image.tsx`
 * attaches itself only where no route below it sets `openGraph`, so a page that
 * does set it must point at the image itself or ship with no preview picture.
 */
export const SHARE_IMAGE = {
  url: '/opengraph-image',
  width: 1200,
  height: 630,
  alt: 'Stackr: Cross-chain Web3 portfolio for self-custody',
};

export function pageMetadata({ title, description, path }: PageMetadataInput): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      url: path,
      siteName: SITE_NAME,
      title,
      description,
      locale: 'en_IE',
      images: [SHARE_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [SHARE_IMAGE],
    },
  };
}
