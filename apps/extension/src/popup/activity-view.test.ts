import type { Transaction } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import {
  filterExtensionActivity,
  formatExtensionActivityRow,
  mergeChainActivity,
} from './activity-view.js';

const SAMPLE_TXS: Transaction[] = [
  {
    chain: 'btc',
    hash: 'a'.repeat(64),
    type: 'receive',
    amount: '0.01',
    counterparty: 'bc1qfrom',
    timestamp: '2026-12-16T10:00:00.000Z',
    confirmed: true,
  },
  {
    chain: 'eth',
    hash: `0x${'b'.repeat(64)}`,
    type: 'send',
    amount: '0.5',
    counterparty: '0x2222222222222222222222222222222222222222',
    timestamp: '2026-12-16T09:00:00.000Z',
    confirmed: true,
  },
  {
    chain: 'stx',
    hash: `0x${'c'.repeat(64)}`,
    type: 'unknown',
    amount: null,
    counterparty: 'SP2',
    timestamp: '2026-12-16T08:00:00.000Z',
    confirmed: true,
  },
];

describe('extension activity view helpers', () => {
  it('filters transactions by chain or returns all', () => {
    expect(filterExtensionActivity(SAMPLE_TXS, 'all')).toHaveLength(3);
    expect(filterExtensionActivity(SAMPLE_TXS, 'eth').map((t) => t.chain)).toEqual(['eth']);
    expect(filterExtensionActivity(SAMPLE_TXS, 'sol')).toEqual([]);
  });

  it('formats direction labels, colors, and signed amounts', () => {
    const [btcTx, ethTx, stxTx] = SAMPLE_TXS;
    if (btcTx === undefined || ethTx === undefined || stxTx === undefined) {
      throw new Error('expected sample transactions');
    }

    const receive = formatExtensionActivityRow(btcTx);
    expect(receive.directionLabel).toBe('RECEIVE · BTC');
    expect(receive.directionColor).toBe('#00d68f');
    expect(receive.amountDisplay).toBe('+0.01 BTC');

    const send = formatExtensionActivityRow(ethTx);
    expect(send.directionLabel).toBe('SEND · ETH');
    expect(send.directionColor).toBe('#ff5247');
    expect(send.amountDisplay).toBe('-0.5 ETH');

    const unknown = formatExtensionActivityRow(stxTx);
    expect(unknown.directionLabel).toBe('UNKNOWN · STX');
    expect(unknown.amountDisplay).toBe('-');
  });

  it('keeps the newest rows of each chain so a busy chain cannot hide the others', () => {
    const btcRows: Transaction[] = Array.from({ length: 40 }, (_, i) => ({
      chain: 'btc',
      hash: `btc-${i}`,
      type: 'receive',
      amount: '0.01',
      counterparty: 'bc1qfrom',
      timestamp: new Date(Date.UTC(2026, 11, 16, 12, 0, 40 - i)).toISOString(),
      confirmed: true,
    }));
    const ethRow: Transaction = {
      chain: 'eth',
      hash: 'eth-old',
      type: 'send',
      amount: '0.5',
      counterparty: '0x2222222222222222222222222222222222222222',
      timestamp: '2026-01-01T00:00:00.000Z',
      confirmed: true,
    };
    const merged = mergeChainActivity(
      [
        { chain: 'btc', result: { status: 'fulfilled', value: btcRows } },
        { chain: 'eth', result: { status: 'fulfilled', value: [ethRow] } },
        { chain: 'sol', result: { status: 'rejected', reason: new Error('rpc down') } },
      ],
      10
    );
    expect(merged.rows.filter((tx) => tx.chain === 'btc')).toHaveLength(10);
    expect(merged.rows[0]?.hash).toBe('btc-0');
    expect(merged.rows.at(-1)?.hash).toBe('eth-old');
    expect(merged.failedChains).toEqual(['sol']);
  });
});
