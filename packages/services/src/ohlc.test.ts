import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchOhlc, normalizeKrakenOhlc, parseKrakenOhlc, type KrakenOhlcRow } from './ohlc';
import { isServiceException } from './service-error';

// Rows as Kraken returns them: [time, open, high, low, close, vwap, volume, count].
const ROW_A: KrakenOhlcRow = [
  1734480000,
  '106152.0',
  '106489.3',
  '100027.8',
  '100166.1',
  '102962.4',
  '3014.79303894',
  56882,
];
const ROW_B: KrakenOhlcRow = [
  1734566400,
  '100166.1',
  '102500.0',
  '95500.0',
  '97450.5',
  '99000.0',
  '4100.5',
  61234,
];

function serviceErrorKind(error: unknown): string | undefined {
  return isServiceException(error) ? error.serviceError.kind : undefined;
}

function caughtFrom(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('normalizeKrakenOhlc', () => {
  it('converts seconds to milliseconds and decimal strings to numbers', () => {
    expect(normalizeKrakenOhlc([ROW_A])).toEqual([
      {
        time: 1734480000000,
        open: 106152,
        high: 106489.3,
        low: 100027.8,
        close: 100166.1,
        volume: 3014.79303894,
      },
    ]);
  });

  it('keeps the rows in the order Kraken sent them', () => {
    const candles = normalizeKrakenOhlc([ROW_A, ROW_B]);

    expect(candles.map((candle) => candle.time)).toEqual([1734480000000, 1734566400000]);
  });

  it('rejects a row whose price is not a number', () => {
    const bad: KrakenOhlcRow = [1734480000, 'n/a', '1', '1', '1', '1', '1', 1];

    expect(() => normalizeKrakenOhlc([bad])).toThrow(/ohlc\.fetchOhlc\(ingress rows\)/);
  });

  it('rejects a price with a thousands separator instead of reading it as 1', () => {
    const bad: KrakenOhlcRow = [1734480000, '1,234.5', '1300', '1200', '1250', '1250', '2', 1];

    expect(() => normalizeKrakenOhlc([bad])).toThrow(/ohlc\.fetchOhlc\(ingress rows\)/);
  });
});

describe('parseKrakenOhlc', () => {
  it('reads the rows from the canonical pair key, ignoring the last cursor', () => {
    const candles = parseKrakenOhlc({
      error: [],
      result: { XXBTZUSD: [ROW_A, ROW_B], last: 1734480000 },
    });

    expect(candles).toHaveLength(2);
    expect(candles[1]?.close).toBe(97450.5);
  });

  it('maps a Kraken error envelope to an upstream failure', () => {
    const caught = caughtFrom(() => parseKrakenOhlc({ error: ['EQuery:Unknown asset pair'] }));

    expect(serviceErrorKind(caught)).toBe('upstream');
  });

  it('maps a Kraken throttle message to rate-limited', () => {
    const caught = caughtFrom(() => parseKrakenOhlc({ error: ['EGeneral:Too many requests'] }));

    expect(serviceErrorKind(caught)).toBe('rate-limited');
  });

  it('rejects a success envelope with no pair rows', () => {
    expect(() => parseKrakenOhlc({ error: [], result: { last: 1 } })).toThrow(
      /ohlc\.fetchOhlc\(ingress rows\)/
    );
  });

  it('rejects a price with a thousands separator instead of reading it as 1', () => {
    const payload = {
      error: [],
      result: { XXBTZUSD: [[1734480000, '1,234.5', '1', '1', '1', '1', '1', 1]], last: 0 },
    };

    expect(() => parseKrakenOhlc(payload)).toThrow(/ohlc\.fetchOhlc\(ingress rows\)/);
  });

  it('rejects a row of the wrong shape', () => {
    expect(() =>
      parseKrakenOhlc({ error: [], result: { SOLUSD: [[1734480000, 1, 2, 3]], last: 1 } })
    ).toThrow(/ohlc\.fetchOhlc\(ingress rows\)/);
  });
});

describe('fetchOhlc', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubKraken(body: unknown, status: number = 200) {
    const fetchMock = vi.fn(async (_url: string) => Response.json(body, { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('requests the USD pair and the interval in minutes', async () => {
    const fetchMock = stubKraken({ error: [], result: { XXBTZUSD: [ROW_A], last: 1 } });

    await fetchOhlc('btc', '4h');

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=240'
    );
  });

  it('uses a USD pair for every chain', async () => {
    const fetchMock = stubKraken({ error: [], result: { ANY: [ROW_A], last: 1 } });

    await fetchOhlc('eth', '1h');
    await fetchOhlc('sol', '1d');
    await fetchOhlc('stx', '1w');
    await fetchOhlc('sui', '1d');

    expect(fetchMock.mock.calls.map((call) => call[0].split('?')[1])).toEqual([
      'pair=ETHUSD&interval=60',
      'pair=SOLUSD&interval=1440',
      'pair=STXUSD&interval=10080',
      'pair=SUIUSD&interval=1440',
    ]);
  });

  it('returns normalized candles', async () => {
    stubKraken({ error: [], result: { XXBTZUSD: [ROW_A, ROW_B], last: 1 } });

    const candles = await fetchOhlc('btc', '1d');

    expect(candles).toHaveLength(2);
    expect(candles[0]?.time).toBe(1734480000000);
  });

  it('maps HTTP 429 to rate-limited', async () => {
    stubKraken({}, 429);

    await expect(fetchOhlc('btc', '1d')).rejects.toSatisfy(
      (error) => serviceErrorKind(error) === 'rate-limited'
    );
  });

  it('maps a 5xx to an upstream failure', async () => {
    stubKraken({}, 503);

    await expect(fetchOhlc('btc', '1d')).rejects.toSatisfy(
      (error) => serviceErrorKind(error) === 'upstream'
    );
  });
});
