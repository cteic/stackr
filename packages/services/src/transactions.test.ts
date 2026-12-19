import { afterEach, describe, expect, it, vi } from 'vitest';

import { isServiceException } from './service-error';
import {
  fetchTransactions,
  normalizeBtcTransactions,
  normalizeEthTransactions,
  normalizeSolTransactionDetail,
  normalizeSolTransactions,
  normalizeStxTransactions,
  normalizeSuiTransactions,
} from './transactions';

const ME = 'bc1qme';

describe('normalizeBtcTransactions', () => {
  it('marks a tx that pays the watched address as a receive and sums those outputs', () => {
    const txs = [
      {
        txid: 'tx1',
        vout: [
          { scriptpubkey_address: ME, value: 50_000_000 },
          { scriptpubkey_address: 'bc1qother', value: 10_000_000 },
        ],
        vin: [{ prevout: { scriptpubkey_address: 'bc1qsender' } }],
        status: { confirmed: true, block_time: 1_700_000_000 },
      },
    ];

    expect(normalizeBtcTransactions(txs, ME)).toEqual([
      {
        hash: 'tx1',
        chain: 'btc',
        type: 'receive',
        amount: '0.50000000',
        counterparty: 'bc1qsender',
        timestamp: new Date(1_700_000_000 * 1000).toISOString(),
        confirmed: true,
      },
    ]);
  });

  it('does not report zero for missing watched input amounts with no change', () => {
    const txs = [
      {
        txid: 'tx2',
        vout: [{ scriptpubkey_address: 'bc1qdest', value: 20_000_000 }],
        vin: [{ prevout: { scriptpubkey_address: ME } }],
        status: undefined,
      },
    ];

    const [tx] = normalizeBtcTransactions(txs, ME);
    expect(tx).toMatchObject({
      type: 'unknown',
      amount: null,
      counterparty: 'unknown',
      confirmed: false,
    });
  });

  it('does not label partial watched input data and watched change as a receive', () => {
    const [tx] = normalizeBtcTransactions(
      [
        {
          txid: 'missing-input',
          vin: [
            { prevout: { scriptpubkey_address: ME, value: 5_000_000 } },
            { prevout: { scriptpubkey_address: ME } },
          ],
          vout: [{ scriptpubkey_address: ME, value: 10_000_000 }],
        },
      ],
      ME
    );
    expect(tx).toMatchObject({ type: 'unknown', amount: null, counterparty: 'unknown' });
  });

  it('does not label incomplete watched outputs as a send', () => {
    const [tx] = normalizeBtcTransactions(
      [
        {
          txid: 'missing-output',
          vin: [{ prevout: { scriptpubkey_address: ME, value: 5_000_000 } }],
          vout: [{ scriptpubkey_address: ME }],
        },
      ],
      ME
    );
    expect(tx).toMatchObject({ type: 'unknown', amount: null });
  });

  it('labels a send that returns change as a send of spent minus change, fee included', () => {
    const txs = [
      {
        txid: 'tx3',
        vout: [
          { scriptpubkey_address: 'bc1qdest', value: 30_000_000 },
          { scriptpubkey_address: ME, value: 19_990_000 },
        ],
        vin: [{ prevout: { scriptpubkey_address: ME, value: 50_000_000 } }],
        status: { confirmed: true, block_time: 1_700_000_000 },
      },
    ];

    const [tx] = normalizeBtcTransactions(txs, ME);
    expect(tx).toMatchObject({ type: 'send', amount: '0.30010000', counterparty: 'bc1qdest' });
  });

  it('nets several watched inputs against the change output', () => {
    const txs = [
      {
        txid: 'tx4',
        vout: [
          { scriptpubkey_address: 'bc1qdest', value: 70_000 },
          { scriptpubkey_address: ME, value: 28_000 },
        ],
        vin: [
          { prevout: { scriptpubkey_address: ME, value: 60_000 } },
          { prevout: { scriptpubkey_address: ME, value: 40_000 } },
        ],
        status: { confirmed: true, block_time: 1_700_000_000 },
      },
    ];

    const [tx] = normalizeBtcTransactions(txs, ME);
    expect(tx).toMatchObject({ type: 'send', amount: '0.00072000' });
  });

  it('reports a receive as the net when the watched address also funded part of it', () => {
    const txs = [
      {
        txid: 'tx5',
        vout: [{ scriptpubkey_address: ME, value: 150_000 }],
        vin: [
          { prevout: { scriptpubkey_address: 'bc1qpayjoin', value: 101_000 } },
          { prevout: { scriptpubkey_address: ME, value: 50_000 } },
        ],
        status: { confirmed: true, block_time: 1_700_000_000 },
      },
    ];

    const [tx] = normalizeBtcTransactions(txs, ME);
    expect(tx).toMatchObject({
      type: 'receive',
      amount: '0.00100000',
      counterparty: 'bc1qpayjoin',
    });
  });
});

describe('normalizeEthTransactions', () => {
  it('uses case-insensitive to/from matching to assign direction', () => {
    const txs = [
      {
        hash: '0x1',
        from: '0xSENDER',
        to: ME.toUpperCase(),
        value: '1000000000000000000',
        timeStamp: '1700000000',
        txreceipt_status: '1',
      },
    ];

    expect(normalizeEthTransactions(txs, ME)).toEqual([
      {
        hash: '0x1',
        chain: 'eth',
        type: 'receive',
        amount: '1.00000000',
        counterparty: '0xSENDER',
        timestamp: new Date(1_700_000_000 * 1000).toISOString(),
        confirmed: true,
      },
    ]);
  });
});

describe('normalizeStxTransactions', () => {
  it('keeps only token_transfers and normalizes micro-STX amounts', () => {
    const txs = [
      {
        tx_id: 'st1',
        tx_type: 'token_transfer',
        tx_status: 'success',
        sender_address: 'SPsender',
        burn_block_time_iso: '2026-01-01T00:00:00.000Z',
        token_transfer: { recipient_address: 'SPme', amount: '2000000' },
      },
      { tx_id: 'st2', tx_type: 'contract_call', tx_status: 'success' },
    ];

    expect(normalizeStxTransactions(txs, 'SPme')).toEqual([
      {
        hash: 'st1',
        chain: 'stx',
        type: 'receive',
        amount: '2.000000',
        counterparty: 'SPsender',
        timestamp: '2026-01-01T00:00:00.000Z',
        confirmed: true,
      },
    ]);
  });
});

describe('normalizeSolTransactions', () => {
  it('placeholders direction/amount and derives confirmed from err === null', () => {
    const sigs = [
      { signature: 'sig1', blockTime: 1_700_000_000, err: null },
      { signature: 'sig2', blockTime: null, err: { InstructionError: [] } },
    ];

    const result = normalizeSolTransactions(sigs);

    expect(result[0]).toMatchObject({
      hash: 'sig1',
      type: 'receive',
      amount: '0',
      confirmed: true,
    });
    expect(result[1]).toMatchObject({ hash: 'sig2', confirmed: false });
  });
});

describe('normalizeSolTransactionDetail', () => {
  const ME = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
  const THEM = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
  const BLOCK_TIME = 1_700_000_000;

  function detail(
    accountKeys: string[],
    preBalances: number[],
    postBalances: number[],
    fee = 5_000,
    err: unknown = null
  ) {
    return {
      transaction: {
        signatures: ['sig1'],
        message: { accountKeys: accountKeys.map((pubkey) => ({ pubkey })) },
      },
      meta: { fee, preBalances, postBalances, err },
      blockTime: BLOCK_TIME,
    };
  }

  it('reads a receive from the owner lamport delta', () => {
    // The owner is not the fee payer here, so no fee is added back.
    const tx = normalizeSolTransactionDetail(
      ME,
      detail([THEM, ME], [3_000_000_000, 0], [1_999_995_000, 1_000_000_000])
    );

    expect(tx).toMatchObject({
      hash: 'sig1',
      chain: 'sol',
      type: 'receive',
      amount: '1.000000000',
      counterparty: THEM,
      confirmed: true,
    });
  });

  it('excludes the fee when the owner paid it, so a send reports the transfer', () => {
    const tx = normalizeSolTransactionDetail(
      ME,
      detail([ME, THEM], [2_000_000_000, 0], [999_995_000, 1_000_000_000])
    );

    expect(tx).toMatchObject({
      type: 'send',
      // 1.000000000 transferred, not 1.000005000 including the fee.
      amount: '1.000000000',
      counterparty: THEM,
    });
  });

  it('leaves the counterparty unknown when nothing opposes the owner delta', () => {
    // A fee-only transaction: the owner loses the fee and nobody gains.
    const tx = normalizeSolTransactionDetail(ME, detail([ME], [1_000_000_000], [999_995_000]));

    expect(tx).toMatchObject({ counterparty: 'unknown', amount: '0.000000000' });
  });

  it('marks a failed transaction unconfirmed', () => {
    const tx = normalizeSolTransactionDetail(
      ME,
      detail([ME, THEM], [1_000_000_000, 0], [999_995_000, 0], 5_000, { InstructionError: [] })
    );

    expect(tx?.confirmed).toBe(false);
  });

  it('degrades to a zero-amount row when the address is not an account key', () => {
    const tx = normalizeSolTransactionDetail(ME, detail([THEM], [1_000], [1_000]));

    expect(tx).toMatchObject({ amount: '0', counterparty: 'unknown', type: 'receive' });
  });

  it('degrades to a zero-amount row when balance metadata is missing', () => {
    const tx = normalizeSolTransactionDetail(ME, {
      transaction: { signatures: ['sig1'], message: { accountKeys: [{ pubkey: ME }] } },
      meta: null,
      blockTime: BLOCK_TIME,
    });

    expect(tx).toMatchObject({ amount: '0', confirmed: false });
  });
});

describe('normalizeSuiTransactions', () => {
  const SUI = '0x2::sui::SUI';
  const SUI_ME = `0x${'a'.repeat(64)}`;
  const SUI_OTHER = `0x${'b'.repeat(64)}`;

  it('reads direction and amount from the watched address SUI balance delta', () => {
    const txs = [
      {
        digest: 'd_in',
        timestampMs: '1700000000000',
        transaction: { data: { sender: SUI_OTHER } },
        balanceChanges: [
          { coinType: SUI, amount: '1500000000', owner: { AddressOwner: SUI_ME } },
          { coinType: SUI, amount: '-1500000000', owner: { AddressOwner: SUI_OTHER } },
        ],
      },
    ];

    expect(normalizeSuiTransactions(txs, SUI_ME)).toEqual([
      {
        hash: 'd_in',
        chain: 'sui',
        type: 'receive',
        amount: '1.500000000',
        counterparty: SUI_OTHER,
        timestamp: new Date(1_700_000_000_000).toISOString(),
        confirmed: true,
      },
    ]);
  });

  it('marks a negative delta as a send and reports the recipient as counterparty', () => {
    const txs = [
      {
        digest: 'd_out',
        timestampMs: '1700000001000',
        transaction: { data: { sender: SUI_ME } },
        balanceChanges: [
          { coinType: SUI, amount: '-2000000000', owner: { AddressOwner: SUI_ME } },
          { coinType: SUI, amount: '2000000000', owner: { AddressOwner: SUI_OTHER } },
        ],
      },
    ];

    const [tx] = normalizeSuiTransactions(txs, SUI_ME);
    expect(tx).toMatchObject({ type: 'send', amount: '2.000000000', counterparty: SUI_OTHER });
  });

  it('dedupes overlapping From/To blocks on digest and sorts newest first', () => {
    const base = {
      transaction: { data: { sender: SUI_OTHER } },
      balanceChanges: [{ coinType: SUI, amount: '1000000000', owner: { AddressOwner: SUI_ME } }],
    };
    const txs = [
      { digest: 'old', timestampMs: '1700000000000', ...base },
      { digest: 'new', timestampMs: '1700000005000', ...base },
      { digest: 'old', timestampMs: '1700000000000', ...base },
    ];

    const result = normalizeSuiTransactions(txs, SUI_ME);
    expect(result.map((t) => t.hash)).toEqual(['new', 'old']);
  });

  it('falls back to amount 0 and sender-based direction when no SUI moves for the address', () => {
    const txs = [
      {
        digest: 'd_obj',
        timestampMs: '1700000002000',
        transaction: { data: { sender: SUI_ME } },
        balanceChanges: [
          { coinType: '0x2::other::COIN', amount: '5', owner: { AddressOwner: SUI_ME } },
        ],
      },
    ];

    const [tx] = normalizeSuiTransactions(txs, SUI_ME);
    expect(tx).toMatchObject({ type: 'send', amount: '0.000000000', counterparty: 'unknown' });
  });
});

describe('fetchSolTransactions failure handling', () => {
  const ME = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
  const SIGNATURE = 'sig-1';

  function signaturePage() {
    return Response.json({
      result: [{ signature: SIGNATURE, slot: 1, blockTime: 1_700_000_000, err: null }],
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('surfaces a rate limit on the detail read instead of degrading silently', async () => {
    // The signature list succeeds; enriching it with lamport deltas is refused.
    let call = 0;
    vi.stubGlobal('fetch', async () => {
      call += 1;
      return call === 1 ? signaturePage() : new Response('{}', { status: 429 });
    });

    // Returning amountless rows here would resolve the query successfully, so
    // the UI would cache them and never show its rate-limit state.
    const error: unknown = await fetchTransactions('sol', ME).catch((e: unknown) => e);
    expect(isServiceException(error) && error.serviceError.kind).toBe('rate-limited');
  });

  it('still renders signature-only rows when the detail read fails for another reason', async () => {
    let call = 0;
    vi.stubGlobal('fetch', async () => {
      call += 1;
      return call === 1 ? signaturePage() : new Response('{}', { status: 503 });
    });

    const transactions = await fetchTransactions('sol', ME);

    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({ hash: SIGNATURE, chain: 'sol' });
  });
});

describe('normalizeBtcTransactions edge cases', () => {
  it('treats a zero-net tx the address did not fund as a receive', () => {
    const [tx] = normalizeBtcTransactions(
      [
        {
          txid: 'zero',
          vout: [{ scriptpubkey_address: ME, value: 0 }],
          vin: [{ prevout: { scriptpubkey_address: 'bc1qsender', value: 1_000 } }],
          status: { confirmed: true },
        },
      ],
      ME
    );

    expect(tx).toMatchObject({ type: 'receive', amount: '0.00000000', counterparty: 'bc1qsender' });
  });

  it('leaves the counterparty unknown on a receive with no foreign input', () => {
    const [tx] = normalizeBtcTransactions(
      [{ txid: 'coinbase', vout: [{ scriptpubkey_address: ME, value: 625_000_000 }], vin: [] }],
      ME
    );

    expect(tx).toMatchObject({ type: 'receive', counterparty: 'unknown', confirmed: false });
  });

  it('leaves the counterparty unknown on a send whose outputs all return to the address', () => {
    const [tx] = normalizeBtcTransactions(
      [
        {
          txid: 'consolidate',
          vout: [{ scriptpubkey_address: ME, value: 9_000 }],
          vin: [{ prevout: { scriptpubkey_address: ME, value: 10_000 } }],
        },
      ],
      ME
    );

    expect(tx).toMatchObject({ type: 'send', amount: '0.00001000', counterparty: 'unknown' });
  });
});

describe('normalizeEthTransactions with sparse rows', () => {
  it('sends to an unknown counterparty with a zero amount when fields are missing', () => {
    const [tx] = normalizeEthTransactions([{ hash: '0x2' }], ME);

    expect(tx).toEqual({
      hash: '0x2',
      chain: 'eth',
      type: 'send',
      amount: '0.00000000',
      counterparty: 'unknown',
      timestamp: new Date(0).toISOString(),
      confirmed: false,
    });
  });

  it('leaves the counterparty unknown on a receive without a from address', () => {
    const [tx] = normalizeEthTransactions([{ hash: '0x3', to: ME }], ME);

    expect(tx).toMatchObject({ type: 'receive', counterparty: 'unknown' });
  });
});

describe('normalizeStxTransactions with sparse rows', () => {
  it('reports a send with an unknown recipient and zero amount', () => {
    const [tx] = normalizeStxTransactions(
      [{ tx_id: 'st3', tx_type: 'token_transfer', tx_status: 'pending' }],
      'SPme'
    );

    expect(tx).toMatchObject({
      type: 'send',
      amount: '0.000000',
      counterparty: 'unknown',
      confirmed: false,
    });
    expect(Number.isNaN(Date.parse(tx?.timestamp ?? ''))).toBe(false);
  });

  it('reports a receive with an unknown sender', () => {
    const [tx] = normalizeStxTransactions(
      [
        {
          tx_id: 'st4',
          tx_type: 'token_transfer',
          token_transfer: { recipient_address: 'SPme', amount: '1' },
        },
      ],
      'SPme'
    );

    expect(tx).toMatchObject({ type: 'receive', counterparty: 'unknown', amount: '0.000001' });
  });
});

describe('normalizeSolTransactionDetail edge cases', () => {
  const ME = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
  const THEM = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';

  it('returns null when the transaction has no signature', () => {
    const tx = normalizeSolTransactionDetail(ME, {
      transaction: { signatures: [], message: { accountKeys: [{ pubkey: ME }] } },
      meta: { fee: 0, preBalances: [0], postBalances: [0], err: null },
    });

    expect(tx).toBeNull();
  });

  it('treats missing balance entries as zero and still stamps a time', () => {
    const tx = normalizeSolTransactionDetail(ME, {
      transaction: {
        signatures: ['sig2'],
        message: { accountKeys: [{ pubkey: THEM }, { pubkey: ME }] },
      },
      meta: { fee: 5_000, preBalances: [], postBalances: [], err: null },
      blockTime: null,
    });

    expect(tx).toMatchObject({ type: 'receive', amount: '0.000000000', counterparty: 'unknown' });
    expect(Number.isNaN(Date.parse(tx?.timestamp ?? ''))).toBe(false);
  });
});

describe('normalizeSuiTransactions ordering', () => {
  const SUI = '0x2::sui::SUI';
  const SUI_ME = `0x${'a'.repeat(64)}`;

  it('orders blocks newest first and keeps equal timestamps stable', () => {
    const block = (digest: string, timestampMs: string) => ({
      digest,
      timestampMs,
      balanceChanges: [{ coinType: SUI, amount: '1', owner: { AddressOwner: SUI_ME } }],
    });

    const result = normalizeSuiTransactions(
      [
        block('old', '1700000000000'),
        block('new', '1800000000000'),
        block('same', '1700000000000'),
      ],
      SUI_ME
    );

    expect(result.map((tx) => tx.hash)).toEqual(['new', 'old', 'same']);
  });

  it('stamps a block without a timestamp and an unowned recipient as unknown', () => {
    const [tx] = normalizeSuiTransactions(
      [
        {
          digest: 'no-time',
          timestampMs: null,
          transaction: null,
          balanceChanges: [
            { coinType: SUI, amount: '-5', owner: { AddressOwner: SUI_ME } },
            { coinType: SUI, amount: '5', owner: 'Immutable' },
          ],
        },
      ],
      SUI_ME
    );

    expect(tx).toMatchObject({ type: 'send', counterparty: 'unknown', amount: '0.000000005' });
    expect(Number.isNaN(Date.parse(tx?.timestamp ?? ''))).toBe(false);
  });

  it('ignores an owner whose address is not a string', () => {
    const [tx] = normalizeSuiTransactions(
      [
        {
          digest: 'odd-owner',
          timestampMs: '1700000000000',
          transaction: { data: { sender: SUI_ME } },
          balanceChanges: [{ coinType: SUI, amount: '7', owner: { AddressOwner: 42 } }],
        },
      ],
      SUI_ME
    );

    expect(tx).toMatchObject({ type: 'send', amount: '0.000000000', counterparty: 'unknown' });
  });
});

describe('fetchTransactions per chain', () => {
  const BTC = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
  const ETH = '0x00000000219ab540356cBB839Cbe05303d7705Fa';
  const STX = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
  const SOL = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
  const SUI = `0x${'a'.repeat(64)}`;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function respondWith(...bodies: Array<Response | (() => Response)>) {
    let call = 0;
    vi.stubGlobal('fetch', async () => {
      const next = bodies[Math.min(call, bodies.length - 1)];
      call += 1;
      return typeof next === 'function' ? next() : next;
    });
  }

  it('normalizes Bitcoin activity from Blockstream', async () => {
    respondWith(
      Response.json([
        {
          txid: 'btc1',
          vout: [{ scriptpubkey_address: BTC, value: 100_000 }],
          vin: [{ prevout: { scriptpubkey_address: 'bc1qsender', value: 200_000 } }],
          status: { confirmed: true, block_time: 1_700_000_000 },
        },
      ])
    );

    const [tx] = await fetchTransactions('btc', BTC);

    expect(tx).toMatchObject({ hash: 'btc1', type: 'receive', amount: '0.00100000' });
  });

  it('throws when Blockstream fails', async () => {
    respondWith(new Response('', { status: 500 }));

    await expect(fetchTransactions('btc', BTC)).rejects.toThrow('Blockstream API error: 500');
  });

  it('normalizes Ethereum activity from Etherscan', async () => {
    respondWith(
      Response.json({
        status: '1',
        result: [{ hash: '0xa', from: '0xother', to: ETH, value: '0', timeStamp: '1' }],
      })
    );

    const [tx] = await fetchTransactions('eth', ETH);

    expect(tx).toMatchObject({ hash: '0xa', type: 'receive', counterparty: '0xother' });
  });

  it('returns no Ethereum activity when Etherscan reports no transactions', async () => {
    respondWith(Response.json({ status: '0', result: 'No transactions found' }));

    await expect(fetchTransactions('eth', ETH)).resolves.toEqual([]);
  });

  it('throws when Etherscan fails', async () => {
    respondWith(new Response('', { status: 502 }));

    await expect(fetchTransactions('eth', ETH)).rejects.toThrow('Etherscan API error: 502');
  });

  it('falls back to keyless Blockscout when Etherscan rejects unkeyed V1/V2 calls', async () => {
    respondWith(
      Response.json({
        status: '0',
        message: 'NOTOK',
        result: 'You are using a deprecated V1 endpoint',
      }),
      Response.json({
        status: '1',
        result: [
          {
            hash: '0xbs1',
            from: '0xsender',
            to: ETH,
            value: '1000000000000000000',
            timeStamp: '1700000000',
            txreceipt_status: '1',
          },
        ],
      })
    );

    const [tx] = await fetchTransactions('eth', ETH);
    expect(tx).toMatchObject({ hash: '0xbs1', type: 'receive', amount: '1.00000000' });
  });

  it('returns no Ethereum activity when Blockscout answers a fresh address with an empty list', async () => {
    respondWith(
      Response.json({
        status: '0',
        message: 'NOTOK',
        result: 'You are using a deprecated V1 endpoint',
      }),
      Response.json({ status: '0', message: 'No transactions found', result: [] })
    );

    await expect(fetchTransactions('eth', ETH)).resolves.toEqual([]);
  });

  it('normalizes Stacks activity from Hiro', async () => {
    respondWith(
      Response.json({
        results: [
          {
            tx_id: 'stx1',
            tx_type: 'token_transfer',
            tx_status: 'success',
            sender_address: STX,
            token_transfer: { recipient_address: 'SPother', amount: '1000000' },
          },
        ],
      })
    );

    const [tx] = await fetchTransactions('stx', STX);

    expect(tx).toMatchObject({ hash: 'stx1', type: 'send', amount: '1.000000' });
  });

  it('throws when Hiro fails', async () => {
    respondWith(new Response('', { status: 503 }));

    await expect(fetchTransactions('stx', STX)).rejects.toThrow('Hiro API error: 503');
  });

  it('returns no Solana activity when the address has no signatures', async () => {
    respondWith(Response.json({ result: null }));

    await expect(fetchTransactions('sol', SOL)).resolves.toEqual([]);
  });

  it('enriches Solana signatures with their lamport deltas', async () => {
    respondWith(
      () =>
        Response.json({
          result: [
            { signature: 'with-detail', blockTime: 1_700_000_000, err: null },
            { signature: 'no-detail', blockTime: 1_700_000_000, err: null },
            { signature: 'unsigned', blockTime: 1_700_000_000, err: null },
          ],
        }),
      () =>
        Response.json([
          {
            id: 0,
            result: {
              transaction: {
                signatures: ['with-detail'],
                message: { accountKeys: [{ pubkey: 'payer' }, { pubkey: SOL }] },
              },
              meta: { fee: 5_000, preBalances: [2_000, 0], postBalances: [0, 1_995], err: null },
              blockTime: 1_700_000_000,
            },
          },
          { id: 1, result: null },
          {
            id: 2,
            result: {
              transaction: { signatures: [], message: { accountKeys: [] } },
              meta: null,
            },
          },
          { id: 9, result: null },
        ])
    );

    const transactions = await fetchTransactions('sol', SOL);

    expect(transactions.map((tx) => [tx.hash, tx.amount])).toEqual([
      ['with-detail', '0.000001995'],
      ['no-detail', '0'],
    ]);
  });

  it('reads Sui activity over GraphQL and maps the long SUI coin type', async () => {
    respondWith(() =>
      Response.json({
        data: {
          address: {
            transactions: {
              nodes: [
                {
                  digest: 'sui1',
                  sender: { address: SUI },
                  effects: {
                    timestamp: '2023-11-14T22:13:20.000Z',
                    balanceChanges: {
                      nodes: [
                        {
                          owner: { address: SUI },
                          coinType: { repr: `0x${'0'.repeat(63)}2::sui::SUI` },
                          amount: '-1500000000',
                        },
                        {
                          owner: { address: `0x${'b'.repeat(64)}` },
                          coinType: { repr: `0x${'0'.repeat(63)}2::sui::SUI` },
                          amount: '1500000000',
                        },
                      ],
                    },
                  },
                },
              ],
            },
          },
        },
      })
    );

    const transactions = await fetchTransactions('sui', SUI);

    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({
      hash: 'sui1',
      type: 'send',
      amount: '1.500000000',
      counterparty: `0x${'b'.repeat(64)}`,
      timestamp: '2023-11-14T22:13:20.000Z',
    });
  });

  it('returns no Sui activity for an address the node has never seen', async () => {
    respondWith(Response.json({ data: { address: null } }));

    await expect(fetchTransactions('sui', SUI)).resolves.toEqual([]);
  });

  it('throws when the Sui GraphQL query fails', async () => {
    respondWith(new Response('', { status: 500 }));

    await expect(fetchTransactions('sui', SUI)).rejects.toThrow('Sui GraphQL error: 500');
  });
});
