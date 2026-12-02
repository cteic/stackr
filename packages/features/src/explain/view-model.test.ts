import { describe, expect, it } from 'vitest';

import { isExplainResult, type ExplainResult } from './explain-result.js';
import { coffeeInvoiceResult, segwitTransactionResult } from './fixtures/results.js';
import {
  announce,
  bitcoinAddressKey,
  expiryBadge,
  formatDuration,
  formatSequence,
  formatTimestamp,
  locktimeBadge,
  locktimeFact,
  networkBadge,
  ownedAddressIndex,
  rbfBadge,
  resultView,
} from './view-model.js';

function checked(value: unknown): ExplainResult {
  if (!isExplainResult(value)) throw new Error('fixture failed the guard');
  return value;
}

describe('badges', () => {
  it.each([
    ['mainnet', 'warning'],
    ['testnet', 'info'],
    ['signet', 'info'],
    ['regtest', 'info'],
  ])('shows %s with tone %s', (network, tone) => {
    expect(networkBadge(network)).toEqual({ label: network, tone });
  });

  it('marks expiry and RBF in words, not only colour', () => {
    expect(expiryBadge(true)).toEqual({ label: 'Expired', tone: 'error' });
    expect(expiryBadge(false)).toEqual({ label: 'Not expired', tone: 'success' });
    expect(rbfBadge(true)).toEqual({ label: 'Replaceable (RBF)', tone: 'warning' });
    expect(rbfBadge(false)).toEqual({ label: 'Not replaceable', tone: 'default' });
  });
});

describe('formatTimestamp', () => {
  it.each([
    ['2017-06-01T10:57:38Z', '2017-06-01 10:57:38 UTC'],
    ['2017-06-01T11:57:38+01:00', '2017-06-01 10:57:38 UTC'],
    ['not a date', 'not a date'],
  ])('formats %s', (input, expected) => {
    expect(formatTimestamp(input)).toBe(expected);
  });
});

describe('formatDuration', () => {
  it.each([
    [0, '0 seconds'],
    [1, '1 second'],
    [59, '59 seconds'],
    [60, '1 minute'],
    [90, '90 seconds'],
    [3600, '1 hour'],
    [86_400, '1 day'],
    [604_800, '1 week'],
    [1_209_600, '2 weeks'],
  ])('formats %s seconds as %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected);
  });
});

describe('formatSequence', () => {
  it.each([
    [0, '0x00000000'],
    [4294967294, '0xfffffffe'],
    [4294967295, '0xffffffff'],
  ])('formats %s as %s', (sequence, expected) => {
    expect(formatSequence(sequence)).toBe(expected);
  });
});

describe('resultView', () => {
  it('builds the invoice view from the coffee example', () => {
    const view = resultView(checked(coffeeInvoiceResult()));
    expect(view.kind).toBe('invoice');
    if (view.kind !== 'invoice') return;
    expect(view.amount).toEqual({ sats: '250,000 sats', btc: '0.0025 BTC' });
    expect(view.headline).toBe(
      'Pay 250,000 sats to 03e715...d9ad for "1 cup coffee". Expired 1 Jun 2017.',
    );
    expect(view.badges.map(badge => badge.label)).toEqual(['mainnet', 'Expired']);
    expect(view.facts).toContainEqual({ label: 'Description', value: '1 cup coffee' });
    expect(view.facts).toContainEqual({
      label: 'Expires',
      value: '2017-06-01 10:58:38 UTC',
      detail: '1 minute after creation at 2017-06-01 10:57:38 UTC',
    });
    expect(view.facts).toContainEqual({
      label: 'Routing',
      value: 'No private routes',
      detail: 'Final hop time lock at least 24 blocks',
    });
    expect(view.facts).toHaveLength(3);
    expect(JSON.parse(view.raw)).toEqual(coffeeInvoiceResult());
    expect(view.raw.startsWith('{\n  "kind": "invoice",\n  "headline": "Pay 250,000 sats')).toBe(
      true,
    );
    expect(view.raw.indexOf('"amount_msat"')).toBeLessThan(view.raw.indexOf('"payee"'));
    expect(view.identifiers.map(identifier => identifier.label)).toEqual([
      'Payment hash',
      'Payee node',
    ]);
    expect(view.features).toEqual([
      'tlv-onion (bit 8, required)',
      'payment-addr (bit 14, required)',
    ]);
    expect(announce(view)).toBe(view.headline);
  });

  it('builds the transaction view from the BIP 143 example', () => {
    const view = resultView(checked(segwitTransactionResult()));
    expect(view.kind).toBe('transaction');
    if (view.kind !== 'transaction') return;
    expect(view.total).toEqual({ sats: '999,996,600 sats', btc: '9.999966 BTC' });
    expect(view.badges.map(badge => badge.label)).toEqual([
      'mainnet',
      'Segwit',
      'Not replaceable',
      'Height lock',
    ]);
    expect(view.facts).toContainEqual({
      label: 'Locktime',
      value:
        'Block 1,170 (it can be mined from block 1,171 on; whether the chain has reached that height needs the current block height, which a raw transaction does not include)',
      detail: 'nLockTime 1170',
    });
    expect(view.facts.find(fact => fact.label === 'Fee')?.value).toBe('Not in the transaction');
    expect(view.inputs).toEqual([
      {
        index: '0',
        outpoint: '77541aeb3c4dac9260b68f74f44c973081a9d4cb2ebe8038b2d70faa201b6bdb:1',
        sequence: '0xfffffffe',
        notes: '2 witness items',
      },
    ]);
    expect(view.outputs[1]).toEqual({
      index: '1',
      amount: { sats: '800,000,000 sats', btc: '8 BTC' },
      destination: '1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8',
      isAddress: true,
      scriptType: 'P2PKH (legacy)',
      copyLabel: 'Copy address',
      copyName: 'Copy address of output 1',
    });
    expect(announce(view)).toBe(
      'Moves 9.999966 BTC from 1 input to 2 outputs. Segwit, locktime at block 1,170.',
    );
  });

  it('shows script hex when an output has no address, and notes coinbase inputs', () => {
    const raw = segwitTransactionResult();
    raw.transaction = {
      ...(typeof raw.transaction === 'object' ? raw.transaction : {}),
      inputs: [
        {
          outpoint: '0000000000000000000000000000000000000000000000000000000000000000:4294967295',
          sequence: 4294967295,
          signals_rbf: true,
          relative_lock: 'none',
          witness_items: 1,
          coinbase: true,
        },
      ],
      outputs: [{ value_sats: '1', script_hex: '6a', script_type: 'null data' }],
    };
    const view = resultView(checked(raw));
    if (view.kind !== 'transaction') throw new Error('want a transaction view');
    expect(view.inputs[0]?.notes).toBe('coinbase, signals RBF, none, 1 witness item');
    expect(view.outputs[0]).toMatchObject({
      destination: '6a',
      isAddress: false,
      copyName: 'Copy script of output 0',
    });
  });

  it('says "any amount" for an invoice without one, and lists the hash and fallback', () => {
    const raw = coffeeInvoiceResult();
    raw.invoice = {
      ...(typeof raw.invoice === 'object' ? raw.invoice : {}),
      amount_msat: undefined,
      description: undefined,
      description_hash: 'ab'.repeat(32),
      fallback_address: 'mk2QpYatsKicvFVuTAQLBryyccRXMUaGHP',
      expired: false,
      blinded_paths: 2,
    };
    const view = resultView(checked(raw));
    if (view.kind !== 'invoice') throw new Error('want an invoice view');
    expect(view.amount).toBeUndefined();
    expect(view.identifiers.map(identifier => identifier.label)).toEqual([
      'Payment hash',
      'Payee node',
      'Description hash',
      'On-chain fallback',
    ]);
    expect(view.facts).toContainEqual({
      label: 'Description',
      value: 'Hashed',
      detail: 'Only its SHA-256 is in the invoice',
    });
    expect(view.facts.find(fact => fact.label === 'Routing')?.value).toBe(
      'No private routes, 2 blinded paths',
    );
    expect(view.headline).not.toBe('');
  });

  it('falls back to a generated sentence when a view has no headline', () => {
    const raw = coffeeInvoiceResult();
    raw.invoice = {
      ...(typeof raw.invoice === 'object' ? raw.invoice : {}),
      amount_msat: undefined,
      expired: false,
    };
    const result = checked(raw);
    if (result.kind !== 'invoice') throw new Error('want an invoice');
    const view = resultView(result);
    expect(announce({ ...view, headline: '' })).toBe(
      'Decoded a Lightning invoice on mainnet for any amount, not expired.',
    );
  });
});

describe('locktime view', () => {
  function withLock(status: string, meaning: string, locktime: number) {
    const raw = segwitTransactionResult();
    raw.transaction = {
      ...(typeof raw.transaction === 'object' ? raw.transaction : {}),
      locktime,
      locktime_status: status,
      locktime_meaning: meaning,
    };
    const result = checked(raw);
    if (result.kind !== 'transaction') throw new Error('want a transaction');
    return result.transaction;
  }

  it.each([
    ['none', undefined],
    ['disabled', undefined],
    ['passed', undefined],
    ['height', 'Height lock'],
    ['pending', 'Time-locked'],
  ] as const)('gives status %s the badge %s', (status, label) => {
    expect(locktimeBadge(status)?.label).toBe(label);
  });

  it.each([
    [
      'zero',
      'none',
      'none, so it can be mined in any block',
      0,
      'None, so it can be mined in any block',
    ],
    [
      'a timestamp in the past',
      'passed',
      '5 Nov 1985, 00:53 UTC (already passed, so it does not delay this transaction)',
      500_000_000,
      '5 Nov 1985, 00:53 UTC (already passed, so it does not delay this transaction)',
    ],
    [
      'a lock switched off by final sequences',
      'disabled',
      'block 840,000 (switched off: every input has sequence 0xffffffff, so it does not delay this transaction)',
      840_000,
      'Block 840,000 (switched off: every input has sequence 0xffffffff, so it does not delay this transaction)',
    ],
  ])('shows %s as Go judged it', (_name, status, meaning, locktime, value) => {
    const fact = locktimeFact(withLock(status, meaning, locktime));
    expect(fact).toEqual({ label: 'Locktime', value, detail: `nLockTime ${String(locktime)}` });
  });

  it('never words a past lock as "cannot be mined"', () => {
    const fact = locktimeFact(
      withLock(
        'passed',
        '5 Nov 1985, 00:53 UTC (already passed, so it does not delay this transaction)',
        500_000_000,
      ),
    );
    expect(fact.value).not.toMatch(/cannot be mined/);
  });

  it('adds a coinbase badge first', () => {
    const raw = segwitTransactionResult();
    raw.transaction = {
      ...(typeof raw.transaction === 'object' ? raw.transaction : {}),
      coinbase: true,
    };
    const view = resultView(checked(raw));
    expect(view.badges[0]).toEqual({ label: 'Coinbase', tone: 'info' });
  });
});

describe('owned outputs', () => {
  const segwit = checked(segwitTransactionResult());

  it('labels an output that pays one of the user’s addresses', () => {
    const view = resultView(segwit, [
      { address: '1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8', label: 'Cold storage' },
    ]);
    if (view.kind !== 'transaction') throw new Error('expected a transaction view');
    expect(view.outputs.map(row => row.owner)).toEqual([undefined, 'Cold storage']);
  });

  it('never matches a base58 address in another case', () => {
    const view = resultView(segwit, [
      { address: '1q5yjkvj5yqwhbbsyebamkfph3ca6g9kk8', label: 'Wrong case' },
    ]);
    if (view.kind !== 'transaction') throw new Error('expected a transaction view');
    expect(view.outputs.every(row => row.owner === undefined)).toBe(true);
  });

  it('compares bech32 addresses without regard to case', () => {
    expect(bitcoinAddressKey('BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4')).toBe(
      'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4',
    );
    expect(bitcoinAddressKey('1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8')).toBe(
      '1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8',
    );
  });

  it('keeps the first label when an address is tracked twice', () => {
    const index = ownedAddressIndex([
      { address: 'tb1qexample', label: 'First' },
      { address: 'TB1QEXAMPLE', label: 'Second' },
      { address: '  ', label: 'Blank' },
    ]);
    expect([...index.entries()]).toEqual([['tb1qexample', 'First']]);
  });
});
