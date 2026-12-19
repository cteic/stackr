import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildHyperliquidCancelAction,
  buildHyperliquidLimitOrderAction,
  fetchHyperliquidAccount,
  fetchHyperliquidCandles,
  fetchHyperliquidMarkets,
  fetchHyperliquidMaxBuilderFee,
  fetchHyperliquidOpenOrders,
  fetchHyperliquidOrderBook,
  formatHyperliquidDecimal,
  formatHyperliquidPrice,
  formatHyperliquidSize,
  HYPERLIQUID_INFO_URL,
  HYPERLIQUID_TESTNET_INFO_URL,
  hyperliquidPriceDecimals,
} from './hyperliquid.js';

function mockJsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('hyperliquid services', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('normalizes metaAndAssetCtxs, skips delisted assets, and guards zero prevDayPx', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse([
        {
          universe: [
            { name: 'BTC', szDecimals: 5, maxLeverage: 40 },
            { name: 'OLD', szDecimals: 2, maxLeverage: 5, isDelisted: true },
            { name: 'NEW', szDecimals: 3, maxLeverage: 10 },
          ],
        },
        [
          {
            funding: '0.00001',
            openInterest: '100',
            prevDayPx: '50000.0',
            dayNtlVlm: '1250000000.5',
            markPx: '52500.0',
            midPx: '52499.5',
          },
          {
            funding: '0',
            openInterest: '0',
            prevDayPx: '1',
            dayNtlVlm: '0',
            markPx: '1',
            midPx: null,
          },
          {
            funding: '-0.00002',
            openInterest: '250',
            prevDayPx: '0',
            dayNtlVlm: '1000',
            markPx: '10.0',
            midPx: null,
          },
        ],
      ])
    );

    const markets = await fetchHyperliquidMarkets();
    expect(fetchMock).toHaveBeenCalledWith(
      HYPERLIQUID_INFO_URL,
      expect.objectContaining({ method: 'POST' })
    );
    expect(markets).toHaveLength(2);
    expect(markets[0]).toMatchObject({
      assetIndex: 0,
      coin: 'BTC',
      maxLeverage: 40,
      markPx: 52500,
      midPx: 52499.5,
      change24hPct: 5,
      openInterestBase: 100,
      openInterestUsd: 5250000,
      volume24hUsd: 1250000000.5,
    });
    expect(markets[0]?.fundingRateAnnualizedPct).toBeCloseTo(8.76, 4);
    expect(markets[1]).toMatchObject({
      assetIndex: 2,
      coin: 'NEW',
      midPx: null,
      change24hPct: 0,
    });
  });

  it('fetches and sorts Hyperliquid OHLC candles into Stackr Candle shape', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse([
        { t: 1700003600000, o: '102', h: '105', l: '101', c: '104', v: '12.5' },
        { t: 1700000000000, o: '100', h: '103', l: '99', c: '102', v: '10.0' },
      ])
    );

    const candles = await fetchHyperliquidCandles('btc', '1h');
    expect(candles).toEqual([
      { time: 1700000000000, open: 100, high: 103, low: 99, close: 102, volume: 10 },
      { time: 1700003600000, open: 102, high: 105, low: 101, close: 104, volume: 12.5 },
    ]);
  });

  it('normalizes Hyperliquid l2Book with spread and midPrice', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({
        coin: 'BTC',
        time: 1700000000000,
        levels: [[{ px: '45799.0', sz: '7.16', n: 37 }], [{ px: '45800.0', sz: '0.36', n: 6 }]],
      })
    );

    const book = await fetchHyperliquidOrderBook('btc');
    expect(book.bestBid).toBe(45799);
    expect(book.bestAsk).toBe(45800);
    expect(book.spread).toBe(1);
    expect(book.midPrice).toBe(45799.5);
    expect(book.bids[0]).toEqual({ price: 45799, size: 7.16, orders: 37 });
  });

  it('rejects non-EVM addresses and parses long/short perp positions', async () => {
    await expect(fetchHyperliquidAccount('bc1qnotanevmaddress')).rejects.toThrow(
      'valid 0x EVM address'
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse({
        marginSummary: {
          accountValue: '12500.50',
          totalNtlPos: '50000.00',
          totalMarginUsed: '2500.00',
        },
        withdrawable: '10000.50',
        assetPositions: [
          {
            position: {
              coin: 'BTC',
              szi: '0.5',
              entryPx: '50000.0',
              positionValue: '26000.0',
              unrealizedPnl: '1000.0',
              returnOnEquity: '0.4',
              liquidationPx: '38000.0',
              marginUsed: '1300.0',
              leverage: { type: 'cross', value: 20 },
            },
          },
          {
            position: {
              coin: 'ETH',
              szi: '-10.0',
              entryPx: '2500.0',
              positionValue: '24000.0',
              unrealizedPnl: '1000.0',
              returnOnEquity: '0.833',
              liquidationPx: null,
              marginUsed: '1200.0',
              leverage: { type: 'isolated', value: 10 },
            },
          },
        ],
      })
    );

    const account = await fetchHyperliquidAccount('0x1111111111111111111111111111111111111111');
    expect(account.accountValueUsd).toBe(12500.5);
    expect(account.withdrawableUsd).toBe(10000.5);
    expect(account.positions).toHaveLength(2);
    expect(account.positions[0]).toMatchObject({
      coin: 'BTC',
      side: 'long',
      size: 0.5,
      liquidationPx: 38000,
      returnOnEquityPct: 40,
    });
    expect(account.positions[1]).toMatchObject({
      coin: 'ETH',
      side: 'short',
      size: 10,
      liquidationPx: null,
      leverageType: 'isolated',
    });
  });

  it('builds canonical Hyperliquid limit order and cancel actions', () => {
    expect(formatHyperliquidDecimal(45000.5)).toBe('45000.5');
    expect(formatHyperliquidDecimal(0.001)).toBe('0.001');
    expect(() => formatHyperliquidDecimal(0)).toThrow();

    expect(
      buildHyperliquidLimitOrderAction({
        assetIndex: 0,
        isBuy: true,
        limitPx: 45000.0,
        size: 0.25,
        reduceOnly: false,
        tif: 'Gtc',
      })
    ).toEqual({
      type: 'order',
      orders: [
        {
          a: 0,
          b: true,
          p: '45000',
          s: '0.25',
          r: false,
          t: { limit: { tif: 'Gtc' } },
        },
      ],
      grouping: 'na',
    });

    expect(buildHyperliquidCancelAction({ assetIndex: 0, orderId: 123456 })).toEqual({
      type: 'cancel',
      cancels: [{ a: 0, o: 123456 }],
    });
    expect(() => buildHyperliquidCancelAction({ assetIndex: -1, orderId: 1 })).toThrow();
  });

  it('rejects invalid EVM addresses and parses open orders', async () => {
    await expect(
      fetchHyperliquidOpenOrders('SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7')
    ).rejects.toThrow('valid 0x EVM address');

    const userAddress = '0x2222222222222222222222222222222222222222';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse([
        {
          coin: 'BTC',
          side: 'B',
          limitPx: '61250.5',
          sz: '0.25',
          origSz: '0.5',
          oid: 987654321,
          timestamp: 1710000000000,
        },
        {
          coin: 'ETH',
          side: 'A',
          limitPx: '3400.0',
          sz: '1.5',
          oid: 987654322,
          timestamp: 1710000005000,
        },
      ])
    );

    const orders = await fetchHyperliquidOpenOrders(`  ${userAddress}  `);
    expect(fetchMock).toHaveBeenCalledWith(
      HYPERLIQUID_INFO_URL,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ type: 'openOrders', user: userAddress }),
      })
    );
    expect(orders).toEqual([
      {
        oid: 987654321,
        coin: 'BTC',
        side: 'buy',
        limitPx: 61250.5,
        size: 0.25,
        origSize: 0.5,
        timestamp: 1710000000000,
      },
      {
        oid: 987654322,
        coin: 'ETH',
        side: 'sell',
        limitPx: 3400,
        size: 1.5,
        origSize: 1.5,
        timestamp: 1710000005000,
      },
    ]);
  });

  it('reads the approved builder fee and refuses a reply that is not a fee', async () => {
    const user = '0x1111111111111111111111111111111111111111';
    const builder = '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD';
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(mockJsonResponse(10)));
    await expect(fetchHyperliquidMaxBuilderFee(user, builder)).resolves.toBe(10);
    expect(fetchMock).toHaveBeenCalledWith(
      HYPERLIQUID_INFO_URL,
      expect.objectContaining({
        body: JSON.stringify({ type: 'maxBuilderFee', user, builder: builder.toLowerCase() }),
      })
    );

    fetchMock.mockImplementation(() => Promise.resolve(mockJsonResponse({ fee: 10 })));
    await expect(fetchHyperliquidMaxBuilderFee(user, builder)).rejects.toThrow();
    await expect(fetchHyperliquidMaxBuilderFee('nope', builder)).rejects.toThrow(
      'valid 0x EVM addresses'
    );
  });

  it('reads every market input from Testnet when asked to', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => Promise.resolve(mockJsonResponse({})));
    const options = { isTestnet: true };
    await Promise.allSettled([
      fetchHyperliquidMarkets(options),
      fetchHyperliquidCandles('BTC', '1h', undefined, options),
      fetchHyperliquidOrderBook('BTC', options),
      fetchHyperliquidAccount('0x1111111111111111111111111111111111111111', options),
      fetchHyperliquidOpenOrders('0x1111111111111111111111111111111111111111', options),
    ]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(
      Array.from({ length: 5 }, () => HYPERLIQUID_TESTNET_INFO_URL)
    );
  });

  describe('Hyperliquid tick and lot rounding', () => {
    it('rounds an ETH perp price to 5 significant figures', () => {
      // ETH perp: szDecimals 4, so at most 2 price decimals.
      expect(formatHyperliquidPrice(3456.75, 4)).toBe('3456.8');
      expect(formatHyperliquidPrice(3456.7, 4)).toBe('3456.7');
    });

    it('rounds a BTC size down to 5 size decimals', () => {
      expect(formatHyperliquidSize(0.123456, 5)).toBe('0.12345');
      expect(formatHyperliquidSize(0.1, 5)).toBe('0.1');
    });

    it('keeps an integer price of any length', () => {
      expect(formatHyperliquidPrice(123456, 5)).toBe('123456');
      expect(formatHyperliquidPrice(98765.4, 5)).toBe('98765');
    });

    it('applies the documented perp examples', () => {
      expect(formatHyperliquidPrice(1234.56, 0)).toBe('1234.6');
      expect(formatHyperliquidPrice(0.001234, 0)).toBe('0.001234');
      expect(formatHyperliquidPrice(0.0012345, 0)).toBe('0.001235');
      expect(formatHyperliquidPrice(0.012345, 1)).toBe('0.01235');
      expect(formatHyperliquidPrice(0.012345, 2)).toBe('0.0123');
    });

    it('allows 8 - szDecimals price decimals on spot', () => {
      expect(formatHyperliquidPrice(0.0001234, 1, 'spot')).toBe('0.0001234');
      expect(formatHyperliquidPrice(0.0001234, 3, 'spot')).toBe('0.00012');
    });

    it('reports the decimals the tick rule allows after rounding', () => {
      expect(hyperliquidPriceDecimals(1.2345, 0)).toBe(4);
      expect(hyperliquidPriceDecimals(0.12345, 0)).toBe(5);
      expect(hyperliquidPriceDecimals(104523.5, 5)).toBe(0);
      expect(hyperliquidPriceDecimals(99999, 5)).toBe(0);
      expect(hyperliquidPriceDecimals(3456.75, 4)).toBe(1);
      // 0.999995 rounds up to 1, which carries at most 4 decimals.
      expect(hyperliquidPriceDecimals(0.999995, 0)).toBe(4);
      // Perps cap at 6 - szDecimals; spot at 8 - szDecimals.
      expect(hyperliquidPriceDecimals(0.0000123, 0)).toBe(6);
      expect(hyperliquidPriceDecimals(0.0000123, 0, 'spot')).toBe(8);
    });

    it('refuses a size that rounds to zero', () => {
      expect(() => formatHyperliquidSize(0.000004, 5)).toThrow(/rounds to zero/);
    });

    it('expands numbers JavaScript prints in exponent form', () => {
      expect(formatHyperliquidPrice(1e-7, 0, 'spot')).toBe('0.0000001');
      expect(formatHyperliquidSize(1e21, 0)).toBe('1000000000000000000000');
    });

    it('rounds the order action when the market size decimals are given', () => {
      const action = buildHyperliquidLimitOrderAction({
        assetIndex: 0,
        isBuy: true,
        limitPx: 101234.56,
        size: 0.123456,
        szDecimals: 5,
      });
      expect(action.orders[0].p).toBe('101235');
      expect(action.orders[0].s).toBe('0.12345');
    });
  });
});
