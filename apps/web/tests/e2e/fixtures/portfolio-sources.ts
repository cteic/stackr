import type { Page, Route } from '@playwright/test';

/**
 * Stand-ins for the remote sources the portfolio reads, so a test can put the
 * real `/` route into a named state: loading, zero, partial or unavailable.
 * Nothing here reaches a network. The two addresses are the published
 * bech32 specification examples, not anyone's wallet.
 */
export const VAULT = {
  id: '0d3f5c1e-8a52-4f0b-9c64-2f7a1b3e5d01',
  label: 'Fixture vault',
  address: 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
};

export const SPENDING = {
  id: '0d3f5c1e-8a52-4f0b-9c64-2f7a1b3e5d02',
  label: 'Fixture spending',
  address: 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3',
};

export const DEMO_VAULT = {
  id: '0d3f5c1e-8a52-4f0b-9c64-2f7a1b3e5d03',
  label: 'Demo · Bitcoin Vault',
  address: 'bc1qdemo0000000000000000000000000000000001',
};

export const STOCK = {
  id: '0d3f5c1e-8a52-4f0b-9c64-2f7a1b3e5d04',
  symbol: 'ACME',
  name: 'Fixture Industries',
  shares: 10,
};

export const BTC_USD = 80_000;
export const STOCK_USD = 120.5;

/** How one source answers: with data, with an empty balance, with a failure, or not yet. */
export type SourceMode = 'ok' | 'zero' | 'fail' | 'hold';

export interface PortfolioSources {
  /** Keyed by address. An address with no entry answers `ok`. */
  balances: Record<string, SourceMode>;
  prices: SourceMode;
  quote: SourceMode;
}

export interface SourceControl {
  /** Change these between steps to restore or break a source. */
  sources: PortfolioSources;
  /** How many times each source was asked, keyed `balance:<address>`, `prices`, `quote`. */
  requests: Map<string, number>;
  /** Lets every held request answer according to the current modes. */
  release: () => void;
}

interface StoredWallet {
  id: string;
  label: string;
  address: string;
}

export interface StoredPortfolio {
  wallets: StoredWallet[];
  demoWalletIds?: string[];
  stock?: boolean;
}

/** Starts the test with these wallets and holdings already saved in the browser. */
export async function storePortfolio(page: Page, portfolio: StoredPortfolio): Promise<void> {
  const wallets = portfolio.wallets.map((wallet) => ({
    ...wallet,
    chain: 'btc',
    createdAt: '2026-01-01T00:00:00.000Z',
  }));
  const walletState = portfolio.demoWalletIds?.length
    ? { wallets, demoIds: portfolio.demoWalletIds }
    : { wallets };
  const holdings = portfolio.stock
    ? [{ ...STOCK, type: 'stock', createdAt: '2026-01-01T00:00:00.000Z' }]
    : [];
  await page.addInitScript(
    (stored) => {
      if (sessionStorage.getItem('stored-portfolio-seeded')) return;
      localStorage.setItem(
        'stackr-wallets',
        JSON.stringify({ version: 1, state: stored.walletState })
      );
      localStorage.setItem(
        'stackr-holdings',
        JSON.stringify({ version: 2, state: { holdings: stored.holdings } })
      );
      sessionStorage.setItem('stored-portfolio-seeded', '1');
    },
    { walletState, holdings }
  );
}

function addressStats(sats: number) {
  return {
    chain_stats: { funded_txo_sum: sats, spent_txo_sum: 0 },
    mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
  };
}

/**
 * Routes every remote read the portfolio makes to a local answer and refuses
 * anything else that would leave the app's own origin.
 */
export async function mockPortfolioSources(
  page: Page,
  initial: PortfolioSources
): Promise<SourceControl> {
  const sources: PortfolioSources = { ...initial, balances: { ...initial.balances } };
  const requests = new Map<string, number>();
  const waiting: (() => void)[] = [];

  function count(key: string) {
    requests.set(key, (requests.get(key) ?? 0) + 1);
  }

  /** Waits while the source is held, then reports the mode it has once released. */
  async function settle(read: () => SourceMode): Promise<SourceMode> {
    while (read() === 'hold') {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    return read();
  }

  async function answerBalance(route: Route, address: string) {
    count(`balance:${address}`);
    const mode = await settle(() => sources.balances[address] ?? 'ok');
    if (mode === 'fail') return route.fulfill({ status: 503, body: 'unavailable' });
    return route.fulfill({ json: addressStats(mode === 'zero' ? 0 : 25_000_000) });
  }

  async function answerPrices(route: Route) {
    count('prices');
    const mode = await settle(() => sources.prices);
    if (mode === 'fail') return route.fulfill({ status: 503, body: 'unavailable' });
    return route.fulfill({ json: { bitcoin: { usd: BTC_USD, usd_24h_change: 1.8 } } });
  }

  async function answerQuote(route: Route) {
    count('quote');
    const mode = await settle(() => sources.quote);
    if (mode === 'fail') return route.fulfill({ status: 503, body: 'unavailable' });
    return route.fulfill({
      json: {
        'Global Quote': {
          '01. symbol': STOCK.symbol,
          '05. price': String(STOCK_USD),
          '09. change': '1.20',
          '10. change percent': '1.00%',
        },
      },
    });
  }

  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'blockstream.info') {
      const [, address, rest] = /^\/api\/address\/([^/]+)(\/.*)?$/.exec(url.pathname) ?? [];
      if (address && !rest) return answerBalance(route, address);
      if (address && rest === '/txs') return route.fulfill({ json: [] });
      return route.fulfill({ status: 404, body: 'not mocked' });
    }
    if (url.hostname === 'api.coingecko.com') {
      if (url.pathname.endsWith('/simple/price')) return answerPrices(route);
      if (sources.prices !== 'ok') return route.fulfill({ status: 503, body: 'unavailable' });
      const now = Date.now();
      const prices = Array.from({ length: 24 }, (_, i) => [
        now - (23 - i) * 3_600_000,
        BTC_USD - 1_200 + i * 50,
      ]);
      return route.fulfill({ json: { prices } });
    }
    if (url.hostname !== 'localhost') return route.abort();
    if (url.pathname === '/api/stocks') return answerQuote(route);
    if (url.pathname.startsWith('/api/ordinals/')) {
      return route.fulfill({ json: { items: [], configured: false } });
    }
    if (url.pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.routeWebSocket(/^wss?:\/\/(?!localhost(?::|\/))/, (socket) => socket.close());

  function release() {
    for (const key of Object.keys(sources.balances)) {
      if (sources.balances[key] === 'hold') sources.balances[key] = 'ok';
    }
    if (sources.prices === 'hold') sources.prices = 'ok';
    if (sources.quote === 'hold') sources.quote = 'ok';
    for (const resolve of waiting.splice(0)) resolve();
  }

  return { sources, requests, release };
}

export interface Legibility {
  /** WCAG contrast ratio of the text colour against what is painted behind it. */
  contrast: number;
  /** True when the text is wider or taller than a box that hides its overflow. */
  clipped: boolean;
}

/**
 * Measures one element's text against the flat colours painted behind it.
 * Background images are ignored on purpose, so the number is the contrast
 * the text keeps when artwork is slow or absent.
 */
export function measureLegibility(element: Element): Legibility {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no 2d canvas to measure colours with');

  const chain: Element[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) chain.unshift(node);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 1, 1);
  for (const node of chain) {
    context.fillStyle = getComputedStyle(node).backgroundColor;
    context.fillRect(0, 0, 1, 1);
  }
  const behind = context.getImageData(0, 0, 1, 1).data;
  context.fillStyle = getComputedStyle(element).color;
  context.fillRect(0, 0, 1, 1);
  const text = context.getImageData(0, 0, 1, 1).data;

  function luminance(pixel: Uint8ClampedArray): number {
    const [r, g, b] = [pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0].map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  }
  const [lighter, darker] = [luminance(text), luminance(behind)].sort((a, b) => b - a);
  const contrast = ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);

  function hidesOverflow(node: Element): boolean {
    const style = getComputedStyle(node);
    return style.overflowX !== 'visible' || style.overflowY !== 'visible';
  }
  const ownOverflow =
    hidesOverflow(element) &&
    (element.scrollWidth > element.clientWidth + 1 ||
      element.scrollHeight > element.clientHeight + 1);
  // A parent that hides its overflow cuts the text off just the same, so the
  // text's box is checked against the inside of every such box above it.
  const box = element.getBoundingClientRect();
  let cutByAncestor = false;
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (!hidesOverflow(node)) continue;
    const outer = node.getBoundingClientRect();
    const left = outer.left + node.clientLeft;
    const top = outer.top + node.clientTop;
    if (
      box.left < left - 1 ||
      box.top < top - 1 ||
      box.right > left + node.clientWidth + 1 ||
      box.bottom > top + node.clientHeight + 1
    ) {
      cutByAncestor = true;
    }
  }
  const clipped = ownOverflow || cutByAncestor;
  return { contrast, clipped };
}

/** How far the page is wider than the window. 0 means no sideways scroll. */
export function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
}
