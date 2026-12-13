import { describe, expect, it } from 'vitest';

import { createExplainView, rawJson } from './create-explain-view.js';
import { COFFEE, SEGWIT, TESTNET } from './test-support/results.js';
import { formatDuration, formatTimestamp } from './view-format.js';

describe('createExplainView for an invoice', () => {
  it('leads with the headline and shows the amount, facts and identifiers', () => {
    const view = createExplainView(COFFEE);

    expect(view.kind).toBe('invoice');
    expect(view.announcement).toBe(
      'Pay 250,000 sats to 03e715...d9ad for “1 cup coffee”. Expired 1 Jun 2017.'
    );
    if (view.kind !== 'invoice') throw new Error('expected an invoice');
    expect(view.amount?.sats).toBe('250,000 sats');
    expect(view.badges).toEqual([
      { label: 'mainnet', tone: 'warning' },
      { label: 'Expired', tone: 'error' },
    ]);
    expect(view.facts.map((fact) => fact.label)).toEqual(['Description', 'Expires', 'Routing']);
    expect(view.identifiers.map((identifier) => identifier.label)).toEqual([
      'Payment hash',
      'Payee node',
    ]);
    expect(view.warnings).toEqual([]);
  });

  it('says a hashed description is hashed and lists the fallback address', () => {
    const view = createExplainView(TESTNET);

    expect(view.facts[0]).toMatchObject({ label: 'Description', value: 'Hashed' });
    expect(view.identifiers.map((identifier) => identifier.label)).toContain('On-chain fallback');
  });

  it('flags a description with hidden characters and announces the warning', () => {
    const view = createExplainView({
      ...COFFEE,
      headline: 'Pay 250,000 sats to 03e715...d9ad for "a\u200Bb". Expired 1 Jun 2017.',
      invoice: { ...COFFEE.invoice, description: 'a\u200Bb' },
    });

    expect(view.facts[0]?.safe?.hiddenCount).toBe(1);
    expect(view.warnings).toEqual([
      expect.objectContaining({
        id: 'description',
        title: 'The description contains 1 hidden character',
      }),
    ]);
    expect(view.announcement).toMatch(/1 warning below\.$/);
  });
});

describe('createExplainView for a transaction', () => {
  it('passes owned addresses through to the outputs', () => {
    const address = SEGWIT.transaction.outputs[1]?.address ?? '';
    const view = createExplainView(SEGWIT, [{ address, label: 'Savings' }]);

    if (view.kind !== 'transaction') throw new Error('expected a transaction');
    expect(view.outputs[1]?.owner).toBe('Savings');
    expect(view.announcement).toBe(SEGWIT.headline);
  });
});

describe('rawJson', () => {
  it('puts kind and headline first and sorts the summary keys', () => {
    const lines = rawJson(SEGWIT).split('\n');

    expect(lines[1]).toBe('  "kind": "transaction",');
    expect(lines[2]).toContain('"headline"');
  });

  it('escapes hidden characters so the raw view stays readable and valid JSON', () => {
    const json = rawJson({ ...COFFEE, invoice: { ...COFFEE.invoice, description: 'a\u202Eb' } });

    expect(json).toContain('"description": "a\\u202eb"');
    expect(JSON.parse(json)).toMatchObject({ invoice: { description: 'a\u202Eb' } });
  });
});

describe('formatting', () => {
  it('formats the invoice expiry through the invoice view', () => {
    const view = createExplainView(COFFEE);

    if (view.kind !== 'invoice') throw new Error('expected an invoice');
    expect(view.facts.find((fact) => fact.label === 'Expires')).toMatchObject({
      value: '2017-06-01 10:58:38 UTC',
      detail: '1 minute after creation at 2017-06-01 10:57:38 UTC',
    });
  });

  it('formats timestamps in UTC without a locale', () => {
    expect(formatTimestamp('2017-06-01T10:57:38Z')).toBe('2017-06-01 10:57:38 UTC');
    expect(formatTimestamp('not a date')).toBe('not a date');
  });

  it('picks the largest exact unit for a duration', () => {
    expect(formatDuration(3600)).toBe('1 hour');
    expect(formatDuration(86_400 * 14)).toBe('2 weeks');
    expect(formatDuration(90)).toBe('90 seconds');
  });
});

describe('warnings from the text hygiene findings', () => {
  it('warns about a link and imitation letters in the description', () => {
    const description = 'Refund at evil[.]com, ѕupport team';
    const view = createExplainView({
      ...COFFEE,
      headline: `Pay 250,000 sats to 03e715...d9ad for "${description}". Expired 1 Jun 2017.`,
      invoice: { ...COFFEE.invoice, description },
    });

    expect(view.warnings.map(({ title, body }) => ({ title, body }))).toEqual([
      {
        title: 'The description uses letters that imitate ordinary ones',
        body: expect.stringMatching(/another alphabet that looks Latin/),
      },
      {
        title: 'The description contains a link',
        body: expect.stringMatching(/Stackr does not open it/),
      },
    ]);
  });
});
