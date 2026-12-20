import { describe, expect, it } from 'vitest';

import type { BtcUtxo } from './btc-send.js';
import {
  btcNoChangeFeeSats,
  maxBtcSend,
  maxEthSend,
  maxSendAfterFee,
  maxSolSend,
  maxStxSend,
  maxSuiSend,
  SOL_EMPTIES_ACCOUNT_NOTICE,
  solEmptiesAccountNotice,
  solRentProblem,
} from './max-send.js';

const TX = (n: number) => n.toString(16).padStart(64, '0');

function utxo(n: number, valueSats: bigint): BtcUtxo {
  return { txid: TX(n), vout: 0, valueSats, confirmed: true };
}

describe('maxSendAfterFee', () => {
  it('sends the balance minus the fee and leaves nothing', () => {
    expect(maxSendAfterFee({ balance: 1_000_000n, fee: 180n })).toEqual({
      status: 'ok',
      amount: 999_820n,
      fee: 180n,
      remaining: 0n,
    });
  });

  it('refuses a balance below the fee', () => {
    expect(maxSendAfterFee({ balance: 179n, fee: 180n })).toEqual({
      status: 'insufficient',
      balance: 179n,
      fee: 180n,
    });
  });

  it('refuses a balance exactly equal to the fee, since the amount would be 0', () => {
    expect(maxSendAfterFee({ balance: 180n, fee: 180n }).status).toBe('insufficient');
  });

  it('sends a single base unit when the balance is one above the fee', () => {
    expect(maxSendAfterFee({ balance: 181n, fee: 180n })).toMatchObject({
      status: 'ok',
      amount: 1n,
    });
  });

  it('refuses an amount under the minimum the chain accepts', () => {
    expect(maxSendAfterFee({ balance: 1_000n, fee: 500n, minimumAmount: 546n })).toEqual({
      status: 'below-minimum',
      amount: 500n,
      minimum: 546n,
    });
    expect(maxSendAfterFee({ balance: 1_046n, fee: 500n, minimumAmount: 546n })).toMatchObject({
      status: 'ok',
      amount: 546n,
    });
  });

  it('handles a zero balance and a zero fee', () => {
    expect(maxSendAfterFee({ balance: 0n, fee: 0n }).status).toBe('insufficient');
    expect(maxSendAfterFee({ balance: 5n, fee: 0n })).toMatchObject({ status: 'ok', amount: 5n });
  });

  it('stays exact past the float range', () => {
    // 123456789.123456789123456789 ETH in wei: far beyond Number.MAX_SAFE_INTEGER.
    const balance = 123_456_789_123_456_789_123_456_789n;
    const fee = 1_234_567_890_123n;
    expect(maxSendAfterFee({ balance, fee })).toMatchObject({
      amount: 123_456_789_123_455_554_555_566_666n,
    });
  });

  it('rejects negative inputs and a minimum below 1', () => {
    expect(() => maxSendAfterFee({ balance: -1n, fee: 0n })).toThrow(RangeError);
    expect(() => maxSendAfterFee({ balance: 1n, fee: -1n })).toThrow(RangeError);
    expect(() => maxSendAfterFee({ balance: 1n, fee: 0n, minimumAmount: 0n })).toThrow(RangeError);
  });
});

describe('maxBtcSend', () => {
  it('prices a no-change transaction: 1 input and 1 output is 111 vB', () => {
    expect(btcNoChangeFeeSats(1, 5)).toBe(555n);
    // ceil(10.5 + 2 x 57.5 + 43) = 169 vB.
    expect(btcNoChangeFeeSats(2, 5)).toBe(845n);
    expect(btcNoChangeFeeSats(3, 1)).toBe(226n);
  });

  it('refuses a fractional fee rate or no inputs, so the fee stays an exact integer', () => {
    expect(() => btcNoChangeFeeSats(1, 2.5)).toThrow(RangeError);
    expect(() => btcNoChangeFeeSats(0, 5)).toThrow(RangeError);
    expect(() => btcNoChangeFeeSats(1, 0)).toThrow(RangeError);
  });

  it('spends every spendable coin and leaves exactly the fee', () => {
    const result = maxBtcSend({
      spendable: [utxo(1, 50_000n), utxo(2, 30_000n)],
      feeRateSatPerVbyte: 5,
      dustLimitSats: 546n,
    });
    expect(result).toEqual({ status: 'ok', amount: 79_155n, fee: 845n, remaining: 0n });
  });

  it('reports no spendable coins as insufficient with a zero balance', () => {
    expect(maxBtcSend({ spendable: [], feeRateSatPerVbyte: 5, dustLimitSats: 546n })).toEqual({
      status: 'insufficient',
      balance: 0n,
      fee: 0n,
    });
  });

  it('refuses a coin that only covers the fee, and dust left after the fee', () => {
    expect(
      maxBtcSend({ spendable: [utxo(1, 555n)], feeRateSatPerVbyte: 5, dustLimitSats: 546n })
    ).toMatchObject({ status: 'insufficient' });
    expect(
      maxBtcSend({ spendable: [utxo(1, 1_000n)], feeRateSatPerVbyte: 5, dustLimitSats: 546n })
    ).toEqual({ status: 'below-minimum', amount: 445n, minimum: 546n });
    expect(
      maxBtcSend({ spendable: [utxo(1, 1_000n)], feeRateSatPerVbyte: 5, dustLimitSats: 330n })
    ).toMatchObject({ status: 'ok', amount: 445n });
  });
});

describe('maxStxSend, maxEthSend and maxSuiSend', () => {
  it('STX: unlocked balance minus the transfer fee', () => {
    expect(maxStxSend({ spendableMicroStx: 2_500_000n, feeMicroStx: 180n })).toEqual({
      status: 'ok',
      amount: 2_499_820n,
      fee: 180n,
      remaining: 0n,
    });
    expect(maxStxSend({ spendableMicroStx: 180n, feeMicroStx: 180n }).status).toBe('insufficient');
  });

  it('ETH: balance minus gas limit x max fee per gas', () => {
    const maxFeeWei = 21_000n * 22_000_000_000n;
    expect(maxEthSend({ balanceWei: 10n ** 18n, maxFeeWei })).toEqual({
      status: 'ok',
      amount: 10n ** 18n - 462_000_000_000_000n,
      fee: 462_000_000_000_000n,
      remaining: 0n,
    });
    expect(maxEthSend({ balanceWei: maxFeeWei - 1n, maxFeeWei }).status).toBe('insufficient');
  });

  it('SUI: coin total minus the gas budget', () => {
    expect(maxSuiSend({ totalMist: 5_000_000_000n, gasBudgetMist: 3_114_000n })).toEqual({
      status: 'ok',
      amount: 4_996_886_000n,
      fee: 3_114_000n,
      remaining: 0n,
    });
    expect(maxSuiSend({ totalMist: 3_114_000n, gasBudgetMist: 3_114_000n }).status).toBe(
      'insufficient'
    );
  });
});

describe('maxSolSend', () => {
  const rent = 890_880n;

  it('empties the account: balance minus the 5,000 lamport fee, nothing left below rent', () => {
    expect(
      maxSolSend({
        balanceLamports: 2_000_000_000n,
        feeLamports: 5_000n,
        rentExemptMinimumLamports: rent,
        recipientFunded: true,
      })
    ).toEqual({ status: 'ok', amount: 1_999_995_000n, fee: 5_000n, remaining: 0n });
  });

  it('needs the rent minimum for a recipient that holds no SOL', () => {
    const params = { feeLamports: 5_000n, rentExemptMinimumLamports: rent, recipientFunded: false };
    expect(maxSolSend({ ...params, balanceLamports: 895_879n })).toEqual({
      status: 'below-minimum',
      amount: 890_879n,
      minimum: rent,
    });
    expect(maxSolSend({ ...params, balanceLamports: 895_880n })).toMatchObject({
      status: 'ok',
      amount: rent,
    });
  });

  it('refuses a balance at or below the fee', () => {
    expect(
      maxSolSend({
        balanceLamports: 5_000n,
        feeLamports: 5_000n,
        rentExemptMinimumLamports: rent,
        recipientFunded: true,
      }).status
    ).toBe('insufficient');
  });
});

describe('solRentProblem', () => {
  const base = {
    feeLamports: 5_000n,
    recipientLamports: 1n,
    rentExemptMinimumLamports: 890_880n,
  };

  it('allows a send that leaves 0 or at least the minimum', () => {
    expect(
      solRentProblem({ ...base, balanceLamports: 1_005_000n, amountLamports: 1_000_000n })
    ).toBe(null);
    expect(
      solRentProblem({ ...base, balanceLamports: 1_895_880n, amountLamports: 1_000_000n })
    ).toBe(null);
  });

  it('refuses a remainder between 0 and the minimum', () => {
    expect(
      solRentProblem({ ...base, balanceLamports: 1_895_879n, amountLamports: 1_000_000n })
    ).toEqual({ kind: 'sender-below-rent', remainingLamports: 890_879n });
    expect(
      solRentProblem({ ...base, balanceLamports: 1_005_001n, amountLamports: 1_000_000n })
    ).toEqual({ kind: 'sender-below-rent', remainingLamports: 1n });
  });

  it('refuses more than the balance, counting the fee', () => {
    expect(
      solRentProblem({ ...base, balanceLamports: 1_004_999n, amountLamports: 1_000_000n })
    ).toEqual({ kind: 'insufficient', totalLamports: 1_005_000n });
  });

  it('needs the minimum for an empty recipient', () => {
    const empty = { ...base, recipientLamports: 0n, balanceLamports: 10_000_000_000n };
    expect(solRentProblem({ ...empty, amountLamports: 890_879n })).toEqual({
      kind: 'recipient-below-rent',
    });
    expect(solRentProblem({ ...empty, amountLamports: 890_880n })).toBe(null);
  });

  it('counts only the fee as leaving the account on a send to itself', () => {
    // 1 SOL to itself from 1.000005 SOL: the account ends at 1 SOL, not 0.
    const self = { ...base, recipientLamports: 1_000_005_000n, selfTransfer: true };
    expect(
      solRentProblem({ ...self, balanceLamports: 1_000_005_000n, amountLamports: 999_000_000n })
    ).toBe(null);
    expect(
      solRentProblem({ ...self, balanceLamports: 1_000_005_000n, amountLamports: 1_000_000_000n })
    ).toBe(null);
    // The account must still hold the amount and the fee while it sends.
    expect(
      solRentProblem({ ...self, balanceLamports: 1_000_005_000n, amountLamports: 1_000_000_001n })
    ).toEqual({ kind: 'insufficient', totalLamports: 1_000_005_001n });
    // Below rent after the fee is still refused, whatever the amount.
    expect(solRentProblem({ ...self, balanceLamports: 805_000n, amountLamports: 1n })).toEqual({
      kind: 'sender-below-rent',
      remainingLamports: 800_000n,
    });
  });
});

describe('solEmptiesAccountNotice', () => {
  it('gives the notice only when the send leaves exactly 0 lamports', () => {
    expect(
      solEmptiesAccountNotice({
        balanceLamports: 2_000_000_000n,
        amountLamports: 1_999_995_000n,
        feeLamports: 5_000n,
      })
    ).toBe(SOL_EMPTIES_ACCOUNT_NOTICE);
    expect(SOL_EMPTIES_ACCOUNT_NOTICE).toBe(
      'This empties your Solana account. It reopens when it next receives SOL.'
    );
    expect(
      solEmptiesAccountNotice({
        balanceLamports: 2_000_000_000n,
        amountLamports: 1_999_994_999n,
        feeLamports: 5_000n,
      })
    ).toBeNull();
    expect(
      solEmptiesAccountNotice({
        balanceLamports: 10_000_000n,
        amountLamports: 1_000_000n,
        feeLamports: 5_000n,
      })
    ).toBeNull();
  });

  it('gives no notice on a send to itself, which keeps the amount', () => {
    expect(
      solEmptiesAccountNotice({
        balanceLamports: 2_000_000_000n,
        amountLamports: 1_999_995_000n,
        feeLamports: 5_000n,
        selfTransfer: true,
      })
    ).toBeNull();
  });

  it('refuses negative amounts', () => {
    expect(() =>
      solEmptiesAccountNotice({ balanceLamports: -1n, amountLamports: 0n, feeLamports: 0n })
    ).toThrow(RangeError);
  });
});
