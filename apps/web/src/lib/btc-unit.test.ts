import type { Balance, Chain } from '@stackr/models';
import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from './bdd';
import { formatBalanceAmount, formatSats } from './btc-unit';

const { given, then } = bdd;

function balanceOf(chain: Chain, rawBalance: string, balance: string): Balance {
  return { chain, address: 'sample', rawBalance, balance, updatedAt: '2026-12-15T08:00:00.000Z' };
}

feature('Bitcoin unit', () => {
  scenario('a zero balance reads as zero in both units', () => {
    const zero = given('an empty Bitcoin wallet', () => balanceOf('btc', '0', '0.00000000'));
    then('BTC keeps the decimal text', () =>
      expect(formatBalanceAmount(zero, 'btc')).toBe('0.00000000 BTC')
    );
    then('sats shows a plain zero', () => expect(formatBalanceAmount(zero, 'sats')).toBe('0 sats'));
  });

  scenario('one sat is never rounded away', () => {
    const one = given('a wallet holding a single sat', () => balanceOf('btc', '1', '0.00000001'));
    then('sats shows exactly one', () => expect(formatBalanceAmount(one, 'sats')).toBe('1 sats'));
    then('BTC shows all eight places', () =>
      expect(formatBalanceAmount(one, 'btc')).toBe('0.00000001 BTC')
    );
  });

  scenario('eight decimal places survive the switch', () => {
    const precise = given('a balance that uses every decimal place', () =>
      balanceOf('btc', '12345678', '0.12345678')
    );
    then('sats carries every digit', () =>
      expect(formatBalanceAmount(precise, 'sats')).toBe('12,345,678 sats')
    );
  });

  scenario('sats come from the raw integer, not the display string', () => {
    const truncated = given('a balance whose display string was shortened upstream', () =>
      balanceOf('btc', '142525001', '1.4253')
    );
    then('the sat count is still exact', () =>
      expect(formatBalanceAmount(truncated, 'sats')).toBe('142,525,001 sats')
    );
  });

  scenario('a large balance stays exact past the float range', () => {
    const large = given('the full 21 million supply and one sat more than a float can hold', () =>
      balanceOf('btc', '2100000000000000', '21000000.00000000')
    );
    then('the whole supply reads in sats', () =>
      expect(formatBalanceAmount(large, 'sats')).toBe('2,100,000,000,000,000 sats')
    );
    then('a count above 2^53 keeps its last digit', () =>
      expect(formatSats('9007199254740993')).toBe('9,007,199,254,740,993 sats')
    );
    then('BTC groups the whole part', () =>
      expect(formatBalanceAmount(large, 'btc')).toBe('21,000,000.00000000 BTC')
    );
  });

  scenario('a raw balance that is not an integer keeps the BTC text', () => {
    then('a decimal, a negative, an exponent and an empty string are all refused', () => {
      expect(formatSats('1.5')).toBeNull();
      expect(formatSats('-5')).toBeNull();
      expect(formatSats('1e8')).toBeNull();
      expect(formatSats('')).toBeNull();
    });
    then('the amount falls back to BTC, never an invented sat count', () =>
      expect(formatBalanceAmount(balanceOf('btc', 'n/a', '0.5'), 'sats')).toBe('0.5 BTC')
    );
  });

  scenario('leading zeros in the raw integer are dropped', () => {
    then('the count reads normally', () => expect(formatSats('000250')).toBe('250 sats'));
  });

  scenario('no other chain follows the Bitcoin unit', () => {
    const others = given('one balance on each other chain', () => [
      { balance: balanceOf('stx', '18500000000', '18500.00'), text: '18,500.00 STX' },
      { balance: balanceOf('eth', '14650000000000000000', '14.6500'), text: '14.6500 ETH' },
      { balance: balanceOf('sol', '142800000000', '142.8000'), text: '142.8000 SOL' },
      { balance: balanceOf('sui', '5000000000', '5.0000'), text: '5.0000 SUI' },
    ]);
    then('each reads the same in sats mode as in BTC mode', () => {
      for (const { balance, text } of others) {
        expect(formatBalanceAmount(balance, 'sats')).toBe(text);
        expect(formatBalanceAmount(balance, 'btc')).toBe(text);
      }
    });
  });
});
