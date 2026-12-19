import { base64 } from '@scure/base';
import { describe, expect, it } from 'vitest';

import {
  decodeSuiTransactionData,
  encodeSuiTransferTransactionData,
  SuiTransactionMismatchError,
  verifySuiTransferTransactionData,
  type SuiTransferTransactionParams,
} from './sui-transaction-data.js';

/*
 * Mainnet transaction GRZb1NNca8tSvSaQcNERwaB6wYvPjkZU3AGoTXJWdLUv, a plain SUI
 * transfer, read from https://graphql.mainnet.sui.io/graphql (transactionBcs
 * and transactionJson) on 2026-12-19.
 */
const GOLDEN_BCS =
  'AAACACC62YFSYZuBHgtCKEXzmd/gEdW2CNU8HocW+gXvL/ngTAAIAEbIXiwCAAACAgABAQEAAQECAAABAAADthqnFu10P+nApYuOfMnhuNi09ju5VdGf4o57fV3nLgH2Pb2PDD36+lKVXmqFbnV4EhlBiltvs+C9fO5Glh+M4NNyrkQAAAAAIH8imCMzyfKmSTTEAqZvzLIVN1lulY48lXXgAM04SUa0A7YapxbtdD/pwKWLjnzJ4bjYtPY7uVXRn+KOe31d5y5kAAAAAAAAAEBLTAAAAAAAAA==';
const GOLDEN: SuiTransferTransactionParams = {
  sender: '0x03b61aa716ed743fe9c0a58b8e7cc9e1b8d8b4f63bb955d19fe28e7b7d5de72e',
  recipient: '0xbad98152619b811e0b422845f399dfe011d5b608d53c1e8716fa05ef2ff9e04c',
  amountMist: 2_389_592_000_000n,
  gasPayment: [
    {
      objectId: '0xf63dbd8f0c3dfafa52955e6a856e75781219418a5b6fb3e0bd7cee46961f8ce0',
      version: 1_152_283_347n,
      digest: '9ZHNdhbqspzkYcHKxBT7QH1dBBjhugnJ5kT9UFys4QXM',
    },
  ],
  gasPriceMist: 100n,
  gasBudgetMist: 5_000_000n,
};
const EXPECTED = {
  sender: GOLDEN.sender,
  recipient: GOLDEN.recipient,
  amountMist: GOLDEN.amountMist,
  gasBudgetMist: GOLDEN.gasBudgetMist,
};
const ATTACKER = `0x${'ee'.repeat(32)}`;

describe('Sui transfer TransactionData', () => {
  it('encodes a transfer byte for byte as a real mainnet transfer', () => {
    expect(base64.encode(encodeSuiTransferTransactionData(GOLDEN))).toBe(GOLDEN_BCS);
  });

  it('decodes the mainnet transfer', () => {
    const decoded = decodeSuiTransactionData(base64.decode(GOLDEN_BCS));
    expect(decoded).toMatchObject({
      sender: GOLDEN.sender,
      gasOwner: GOLDEN.sender,
      gasPriceMist: 100n,
      gasBudgetMist: 5_000_000n,
      expiration: { kind: 'None' },
      gasPayment: GOLDEN.gasPayment,
    });
  });

  it('accepts the bytes when they match what the user entered', () => {
    expect(() =>
      verifySuiTransferTransactionData(base64.decode(GOLDEN_BCS), EXPECTED)
    ).not.toThrow();
  });

  it.each([
    ['a different recipient', { ...GOLDEN, recipient: ATTACKER }, /recipient differs/],
    ['a different amount', { ...GOLDEN, amountMist: GOLDEN.amountMist + 1n }, /amount differs/],
    ['a different gas budget', { ...GOLDEN, gasBudgetMist: 900_000_000n }, /gas budget differs/],
    ['a different sender', { ...GOLDEN, sender: ATTACKER }, /sender differs/],
  ])('rejects tampered bytes with %s', (_name, tampered, message) => {
    const bytes = encodeSuiTransferTransactionData(tampered);
    expect(() => verifySuiTransferTransactionData(bytes, EXPECTED)).toThrow(message);
  });

  it('rejects an extra command, an object input and trailing bytes', () => {
    const bytes = base64.decode(GOLDEN_BCS);
    // Commands count byte follows the two pure inputs (2 + 1 + 1 + 1 + 32 + 1 + 1 + 8).
    const extraCommand = Uint8Array.from(bytes);
    extraCommand[47] = 3;
    expect(() => verifySuiTransferTransactionData(extraCommand, EXPECTED)).toThrow(
      SuiTransactionMismatchError
    );

    const objectInput = Uint8Array.from(bytes);
    objectInput[3] = 1;
    expect(() => verifySuiTransferTransactionData(objectInput, EXPECTED)).toThrow(/object input/);

    const trailing = Uint8Array.from([...bytes, 0]);
    expect(() => verifySuiTransferTransactionData(trailing, EXPECTED)).toThrow(/trailing/);
  });

  it('rejects gas paid from a coin the wallet did not choose', () => {
    expect(() =>
      verifySuiTransferTransactionData(base64.decode(GOLDEN_BCS), {
        ...EXPECTED,
        gasPaymentObjectIds: [ATTACKER],
      })
    ).toThrow(/unexpected coin/);
  });
});
