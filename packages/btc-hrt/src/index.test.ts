import { describe, expect, it } from 'vitest';

import * as btcHrt from './index.ts';

describe('@cteic/btc-hrt entry point', () => {
  it('exports no decoder that would load without a baseUrl', () => {
    expect(btcHrt).not.toHaveProperty('explain');
    expect(btcHrt).not.toHaveProperty('load');
    expect(btcHrt).not.toHaveProperty('close');
  });

  it('exports createBtcHrt for callers that pass a baseUrl', () => {
    expect(typeof btcHrt.createBtcHrt).toBe('function');
  });
});
