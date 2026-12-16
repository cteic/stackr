import { base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import { makeUnsignedContractCall, serializeTransaction, uintCV } from '@stacks/transactions';
import { describe, expect, it } from 'vitest';

import { deriveAccount } from './derive.js';
import { describeBtcPsbt, describeStxTransaction } from './describe-transaction.js';
import { buildUnsignedBtcPsbt, buildUnsignedStxTransfer } from './tx-builders.js';

const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const btcAccount = deriveAccount(MNEMONIC, 'btc', 0);
const stxAccount = deriveAccount(MNEMONIC, 'stx', 0);
const stranger = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

describe('describeBtcPsbt', () => {
  it('shows every recipient, the amounts, the change and the fee', () => {
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid: '11'.repeat(32), vout: 0, valueSats: 500_000_000n }],
      senderXOnlyPublicKeyHex: btcAccount.publicKey,
      recipientAddress: stranger,
      amountSats: 400_000_000n,
      changeAddress: btcAccount.address,
      changeSats: 99_990_000n,
    });
    expect(describeBtcPsbt(psbtBase64, btcAccount.publicKey).split('\n')).toEqual([
      'You send: 4.0001 BTC including fee',
      `4 BTC to ${stranger}`,
      `0.9999 BTC to ${btcAccount.address} (you)`,
      'Network fee: 0.0001 BTC',
    ]);
  });

  it('shows the script of an output that has no address', () => {
    const transaction = new btc.Transaction({ allowUnknownOutputs: true });
    const own = btc.p2tr(hex.decode(btcAccount.publicKey));
    transaction.addInput({
      txid: '11'.repeat(32),
      index: 0,
      witnessUtxo: { script: own.script, amount: 100_000n },
    });
    transaction.addOutputAddress(stranger, 90_000n);
    transaction.addOutput({ script: hex.decode('6a026869'), amount: 0n });
    const text = describeBtcPsbt(base64.encode(transaction.toPSBT()), btcAccount.publicKey);
    expect(text).toContain(`0.0009 BTC to ${stranger}`);
    expect(text).toContain('0 BTC to script 6a026869');
  });

  it('refuses a PSBT it cannot read', () => {
    expect(() => describeBtcPsbt('AAAA', btcAccount.publicKey)).toThrow(/cannot be shown/);
  });
});

describe('describeStxTransaction', () => {
  it('shows the recipient, amount, memo and fee of a transfer', async () => {
    const recipient = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
    const { transactionHex } = await buildUnsignedStxTransfer({
      senderPublicKeyHex: stxAccount.publicKey,
      recipientAddress: recipient,
      amountMicroStx: 1_500_000n,
      feeMicroStx: 180n,
      nonce: 0n,
      memo: 'rent',
    });
    const text = describeStxTransaction(transactionHex);
    expect(text).toContain(`Send 1.5 STX to ${recipient}`);
    expect(text).toContain('Memo: rent');
    expect(text).toContain('Network fee: 0.00018 STX');
  });

  it.each([
    ['allow', 'may move any asset'],
    ['deny', 'Any other asset transfer is blocked'],
  ] as const)('shows the contract, arguments and %s mode of a call', async (mode, expected) => {
    const transaction = await makeUnsignedContractCall({
      contractAddress: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      contractName: 'vault',
      functionName: 'withdraw',
      functionArgs: [uintCV(42)],
      postConditionMode: mode,
      publicKey: stxAccount.publicKey,
      network: 'mainnet',
      fee: 1000n,
      nonce: 0n,
    });
    const text = describeStxTransaction(serializeTransaction(transaction));
    expect(text).toContain('Call SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7.vault');
    expect(text).toContain('Function: withdraw');
    expect(text).toContain('Argument 1: u42');
    expect(text).toContain(expected);
  });

  it('refuses bytes it cannot read', () => {
    expect(() => describeStxTransaction('00ff')).toThrow(/cannot be shown/);
  });
});
