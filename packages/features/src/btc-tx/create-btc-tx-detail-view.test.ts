import type { BtcTransaction, BtcTxInput, BtcTxOutput } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import { computeBtcNetEffect, createBtcTxDetailView } from './create-btc-tx-detail-view';

const ME = 'bc1qme';
const MY_OTHER = 'bc1qmine2';
const THEM = 'bc1qthem';

function input(address: string, value: number): BtcTxInput {
  return {
    prevTxid: 'a'.repeat(64),
    prevVout: 0,
    address,
    value,
    scriptType: 'v0_p2wpkh',
    isCoinbase: false,
    sequence: 0xffffffff,
    hasWitness: true,
  };
}

function output(index: number, address: string, value: number): BtcTxOutput {
  return { index, address, value, scriptType: 'v0_p2wpkh' };
}

function tx(inputs: BtcTxInput[], outputs: BtcTxOutput[], fee = 300): BtcTransaction {
  return {
    txid: 'b'.repeat(64),
    version: 2,
    locktime: 0,
    size: 223,
    weight: 562,
    vsize: 141,
    fee,
    feeRate: fee / 141,
    inputs,
    outputs,
    status: {
      confirmed: true,
      blockHeight: 100,
      blockHash: 'c'.repeat(64),
      blockTime: '2026-02-19T22:57:28.000Z',
    },
    flags: { rbf: false, segwit: true, taproot: false },
  };
}

describe('computeBtcNetEffect', () => {
  it('counts a payment to a watched address as incoming', () => {
    const effect = computeBtcNetEffect(
      tx([input(THEM, 100_000)], [output(0, ME, 57_300), output(1, THEM, 42_400)]),
      new Set([ME])
    );
    expect(effect).toEqual({ spent: 0, received: 57_300, net: 57_300, direction: 'incoming' });
  });

  it('nets change against spent inputs, so a send with change is outgoing', () => {
    const effect = computeBtcNetEffect(
      tx([input(ME, 1_000_000)], [output(0, THEM, 200_000), output(1, ME, 799_700)]),
      new Set([ME])
    );
    expect(effect).toEqual({
      spent: 1_000_000,
      received: 799_700,
      net: -200_300,
      direction: 'outgoing',
    });
  });

  it('sums across every watched address', () => {
    const effect = computeBtcNetEffect(
      tx([input(ME, 50_000), input(MY_OTHER, 50_000)], [output(0, THEM, 99_700)]),
      new Set([ME, MY_OTHER])
    );
    expect(effect.spent).toBe(100_000);
    expect(effect.net).toBe(-100_000);
  });

  it('reports a move between watched addresses as self, losing only the fee', () => {
    const effect = computeBtcNetEffect(
      tx([input(ME, 100_000)], [output(0, MY_OTHER, 99_700)]),
      new Set([ME, MY_OTHER])
    );
    expect(effect).toEqual({ spent: 100_000, received: 99_700, net: -300, direction: 'self' });
  });

  it('does not call an externally funded net gain a self transfer', () => {
    const effect = computeBtcNetEffect(
      tx([input(ME, 100_000), input(THEM, 100_000)], [output(0, ME, 199_700)]),
      new Set([ME])
    );
    expect(effect).toEqual({
      spent: 100_000,
      received: 199_700,
      net: 99_700,
      direction: 'incoming',
    });
  });

  it('reports unknown for partial watched input values', () => {
    const incomplete = tx(
      [input(ME, 5_000_000), { ...input(ME, 0), value: null }],
      [output(0, ME, 10_000_000)]
    );
    expect(computeBtcNetEffect(incomplete, new Set([ME]))).toEqual({
      spent: null,
      received: 10_000_000,
      net: null,
      direction: 'unknown',
    });
    expect(createBtcTxDetailView(incomplete, [ME], null).netEffectText).toBeNull();
  });

  it('reports none when no watched address is involved', () => {
    const effect = computeBtcNetEffect(
      tx([input(THEM, 100_000)], [output(0, THEM, 99_700)]),
      new Set([ME])
    );
    expect(effect).toEqual({ spent: 0, received: 0, net: 0, direction: 'none' });
  });
});

describe('createBtcTxDetailView', () => {
  it('marks watched rows, formats amounts and signs the net effect', () => {
    const view = createBtcTxDetailView(
      tx([input(ME, 1_000_000)], [output(0, THEM, 200_000), output(1, ME, 799_700)]),
      [ME],
      null
    );
    expect(view.inputs[0]).toMatchObject({ label: ME, isMine: true, amountText: '0.01000000' });
    expect(view.outputs.map((o) => o.isMine)).toEqual([false, true]);
    expect(view.netEffectText).toBe('-0.00200300');
    expect(view.feeRateText).toBe('2.13');
    expect(view.totalOutText).toBe('0.00999700');
  });

  it('derives confirmations from the tip height', () => {
    const view = createBtcTxDetailView(tx([], [output(0, THEM, 1)]), [], 109);
    expect(view.status).toMatchObject({ confirmed: true, confirmations: 10 });
    expect(view.netEffectText).toBeNull();
  });

  it('shows the block time as an unambiguous UTC date and time', () => {
    const view = createBtcTxDetailView(tx([], [output(0, THEM, 1)]), [], 109);
    expect(view.status).toMatchObject({ blockTimeText: '19 Feb 2026, 22:57 UTC' });
  });

  it('leaves confirmations null until the tip is known', () => {
    const view = createBtcTxDetailView(tx([], [output(0, THEM, 1)]), [], null);
    expect(view.status).toMatchObject({ confirmations: null });
  });

  it('labels a coinbase input and an OP_RETURN output', () => {
    const coinbase: BtcTxInput = { ...input(ME, 0), address: null, value: null, isCoinbase: true };
    const opReturn: BtcTxOutput = { index: 0, address: null, value: 0, scriptType: 'op_return' };
    const view = createBtcTxDetailView(tx([coinbase], [opReturn], 0), [ME], null);
    expect(view.inputs[0]).toMatchObject({ label: 'Coinbase (newly minted)', amountText: null });
    expect(view.outputs[0]).toMatchObject({ label: 'OP_RETURN', isAddress: false });
  });
});
