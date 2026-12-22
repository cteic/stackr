import { Footer } from '@/components/footer';
import { ServiceWorkerRegistrar } from '@/components/service-worker-registrar';
import { WebMcpRegistrar } from '@/components/web-mcp-registrar';
import { FIRST_VISIT_THEME } from '@/lib/first-visit';
import { Providers } from '@/lib/providers';
import { isProductionSiteUrl, resolveSiteUrl, SITE_DESCRIPTION, SITE_NAME } from '@/lib/site';
import { STORED_PORTFOLIO_SCRIPT } from '@/lib/stored-portfolio-hint';
import { JsonLd, organizationSchema, webSiteSchema } from '@/lib/structured-data';
import type { Metadata, Viewport } from 'next';
import {
  Bricolage_Grotesque,
  DM_Mono,
  DM_Sans,
  Hanken_Grotesk,
  IBM_Plex_Mono,
  Open_Sans,
  Schibsted_Grotesk,
  Spline_Sans_Mono,
} from 'next/font/google';

import './globals.css';

// Per-theme typefaces, exposed as CSS variables that each theme class picks up.
const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex-mono',
  display: 'swap',
});
const schibsted = Schibsted_Grotesk({
  subsets: ['latin'],
  variable: '--font-schibsted',
  display: 'swap',
});
const hanken = Hanken_Grotesk({ subsets: ['latin'], variable: '--font-hanken', display: 'swap' });
const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-bricolage',
  display: 'swap',
});
const splineMono = Spline_Sans_Mono({
  subsets: ['latin'],
  variable: '--font-spline-mono',
  display: 'swap',
});

const afterlightSans = DM_Sans({
  subsets: ['latin'],
  variable: '--font-afterlight-sans',
  display: 'swap',
  preload: false,
});
const afterlightMono = DM_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-afterlight-mono',
  display: 'swap',
  preload: false,
});
const afterlightDisplay = Open_Sans({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-afterlight-display',
  display: 'swap',
  preload: false,
});

const fontVars = [
  plexMono.variable,
  schibsted.variable,
  hanken.variable,
  bricolage.variable,
  splineMono.variable,
  afterlightSans.variable,
  afterlightMono.variable,
  afterlightDisplay.variable,
].join(' ');

// The origin this build represents, resolved once (see lib/site.ts). Anything
// other than the production custom domain is a preview Worker — and Workers,
// unlike Pages, send no automatic `X-Robots-Tag: noindex` — so the root
// metadata carries an explicit noindex there instead.
const siteUrl = resolveSiteUrl();
const isProduction = isProductionSiteUrl(siteUrl);

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: `${SITE_NAME}: Multi-Chain Portfolio Tracker`,
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  manifest: '/manifest.json',
  alternates: { canonical: '/' },
  robots: isProduction ? undefined : { index: false, follow: false },
  openGraph: {
    type: 'website',
    url: siteUrl,
    siteName: SITE_NAME,
    title: `${SITE_NAME}: Multi-Chain Portfolio Tracker`,
    description: 'Cross-chain Web3 portfolio for self-custody.',
    locale: 'en_IE',
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE_NAME}: Multi-Chain Portfolio Tracker`,
    description: 'Cross-chain Web3 portfolio for self-custody.',
  },
};

export const viewport: Viewport = {
  themeColor: '#1a1a1a',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`dark theme-${FIRST_VISIT_THEME} ${fontVars}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col">
        <script dangerouslySetInnerHTML={{ __html: STORED_PORTFOLIO_SCRIPT }} />
        <JsonLd schema={organizationSchema(siteUrl)} />
        <JsonLd schema={webSiteSchema(siteUrl)} />
        <ServiceWorkerRegistrar />
        <WebMcpRegistrar />
        <Providers>
          <div className="flex flex-1 flex-col">{children}</div>
        </Providers>
        <Footer />
      </body>
    </html>
  );
}
