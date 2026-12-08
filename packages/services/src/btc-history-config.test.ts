import { describe, expect, it } from 'vitest';

import {
  BTC_HISTORY_PROXY_PATH,
  btcHistoryPublicUrl,
  resolveBtcHistoryUrl,
} from './btc-history-config.js';

describe('resolveBtcHistoryUrl', () => {
  it('targets the same-origin route in the browser', () => {
    expect(resolveBtcHistoryUrl(true)).toBe(BTC_HISTORY_PROXY_PATH);
  });

  it('falls back to the public upstream outside the browser', () => {
    expect(resolveBtcHistoryUrl(false)).toBe(btcHistoryPublicUrl);
  });

  it('asks the upstream for the unsampled daily series', () => {
    const url = new URL(btcHistoryPublicUrl);

    expect(url.searchParams.get('timespan')).toBe('all');
    expect(url.searchParams.get('sampled')).toBe('false');
    expect(url.searchParams.get('format')).toBe('json');
  });
});
