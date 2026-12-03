import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchBtcTipHeight,
  fetchBtcTransaction,
  getMempoolTxUrl,
  normalizeBtcTransaction,
  type EsploraTx,
} from './btc-transaction';

const TXID = '540dc188aade3a05e385d73ba750177cd61783df09f24fd962957c2633c040ed';
const SENDER = 'bc1qgstp56wymznm97rq3wunts029m34fgaf29rm4f';
const ME = 'bc1q86pk0d43vatt8hzcrj265spxk4khxutrzyg72x';

/** Trimmed copy of the live Esplora response for TXID (block 937462). */
const CONFIRMED = {
  txid: TXID,
  version: 2,
  locktime: 0,
  size: 223,
  weight: 562,
  fee: 300,
  vin: [
    {
      txid: '9bf5ca21f3ce0081286198f4f49bf821c98cbd0748815c753bd0302b11cb79e6',
      vout: 1,
      prevout: { scriptpubkey_type: 'v0_p2wpkh', scriptpubkey_address: SENDER, value: 31_105_307 },
      witness: ['3045', '03e8'],
      is_coinbase: false,
      sequence: 0xffffffff,
    },
  ],
  vout: [
    { scriptpubkey_type: 'v0_p2wpkh', scriptpubkey_address: ME, value: 57_300 },
    { scriptpubkey_type: 'v0_p2wpkh', scriptpubkey_address: SENDER, value: 31_047_707 },
  ],
  status: {
    confirmed: true,
    block_height: 937_462,
    block_hash: '00000000000000000000489f7e8a727a576767e20bb3b7b67eedf51fcaab5401',
    block_time: 1_771_541_848,
  },
} satisfies EsploraTx;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('normalizeBtcTransaction', () => {
  it('derives vsize, fee rate and block status from a confirmed tx', () => {
    const tx = normalizeBtcTransaction(CONFIRMED);

    expect(tx.vsize).toBe(141);
    expect(tx.feeRate).toBeCloseTo(300 / 141);
    expect(tx.status).toEqual({
      confirmed: true,
      blockHeight: 937_462,
      blockHash: CONFIRMED.status.block_hash,
      blockTime: new Date(1_771_541_848 * 1000).toISOString(),
    });
    expect(tx.inputs[0]).toMatchObject({ address: SENDER, value: 31_105_307, hasWitness: true });
    expect(tx.outputs.map(o => o.index)).toEqual([0, 1]);
    expect(tx.flags).toEqual({ rbf: false, segwit: true, taproot: false });
  });

  it('reports a mempool tx as unconfirmed with no block fields', () => {
    const tx = normalizeBtcTransaction({ ...CONFIRMED, status: { confirmed: false } });
    expect(tx.status).toEqual({ confirmed: false });
  });

  it('flags RBF when an input sequence is below 0xfffffffe', () => {
    const [input] = CONFIRMED.vin;
    if (!input) throw new Error('fixture has no input');
    const tx = normalizeBtcTransaction({ ...CONFIRMED, vin: [{ ...input, sequence: 0xfffffffd }] });
    expect(tx.flags.rbf).toBe(true);
  });

  it('flags Taproot when any output is a v1 script', () => {
    const tx = normalizeBtcTransaction({
      ...CONFIRMED,
      vout: [
        ...CONFIRMED.vout,
        { scriptpubkey_type: 'v1_p2tr', scriptpubkey_address: 'bc1p0', value: 1 },
      ],
    });
    expect(tx.flags.taproot).toBe(true);
  });

  it('keeps a coinbase input without a previous output and never flags it as RBF', () => {
    const tx = normalizeBtcTransaction({
      ...CONFIRMED,
      fee: 0,
      vin: [
        { txid: '0'.repeat(64), vout: 0xffffffff, prevout: null, is_coinbase: true, sequence: 0 },
      ],
    });
    expect(tx.inputs[0]).toMatchObject({
      isCoinbase: true,
      address: null,
      value: null,
      prevTxid: '',
    });
    expect(tx.flags.rbf).toBe(false);
  });

  it('keeps an OP_RETURN output with a null address', () => {
    const tx = normalizeBtcTransaction({
      ...CONFIRMED,
      vout: [{ scriptpubkey_type: 'op_return', value: 0 }],
    });
    expect(tx.outputs[0]).toEqual({ index: 0, address: null, value: 0, scriptType: 'op_return' });
  });
});

describe('fetchBtcTransaction', () => {
  it('rejects a malformed txid before calling the network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchBtcTransaction('not-a-txid')).rejects.toThrow(/txid/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a payload that does not match the Esplora shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ txid: TXID }), { status: 200 })),
    );
    await expect(fetchBtcTransaction(TXID)).rejects.toThrow(/ingress/);
  });

  it('rejects confirmed data with incomplete block details rather than labelling it pending', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ...CONFIRMED, status: { confirmed: true } }), {
          status: 200,
        }),
      ),
    );
    await expect(fetchBtcTransaction(TXID)).rejects.toThrow(/ingress/);
  });

  it('returns the normalised tx for a valid response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(CONFIRMED), { status: 200 })),
    );
    const tx = await fetchBtcTransaction(TXID);
    expect(tx.txid).toBe(TXID);
  });
});

describe('fetchBtcTipHeight', () => {
  it('parses the plain-text height', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('978514\n', { status: 200 })));
    await expect(fetchBtcTipHeight()).resolves.toBe(978_514);
  });
});

describe('getMempoolTxUrl', () => {
  it('points at mempool.space', () => {
    expect(getMempoolTxUrl(TXID)).toBe(`https://mempool.space/tx/${TXID}`);
  });
});
