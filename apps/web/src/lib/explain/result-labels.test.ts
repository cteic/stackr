import { textSafety } from '@stackr/features/safety';
import { describe, expect, it } from 'vitest';

import { amountLabel, copyLabel, countedTitle, showsPlainValue } from './result-labels';

describe('result labels', () => {
  it('names the copy button after the identifier', () => {
    expect(copyLabel('Payment hash')).toBe('Copy Payment hash');
  });

  it('puts the count after a section title', () => {
    expect(countedTitle('Outputs', 2)).toBe('Outputs (2)');
  });

  it('labels the amount by result kind', () => {
    expect(amountLabel('invoice')).toBe('Amount');
    expect(amountLabel('transaction')).toBe('Total out');
  });
});

describe('showsPlainValue', () => {
  it('shows the plain value when there is no untrusted text', () => {
    expect(showsPlainValue({ label: 'Expires', value: 'soon' })).toBe(true);
  });

  it('shows the plain value, such as (empty), when the untrusted text is empty', () => {
    const fact = { label: 'Description', value: '(empty)', safe: textSafety.inspect('') };
    expect(showsPlainValue(fact)).toBe(true);
  });

  it('shows the checked text when it has content', () => {
    const fact = { label: 'Description', value: 'x', safe: textSafety.inspect('x') };
    expect(showsPlainValue(fact)).toBe(false);
  });
});
