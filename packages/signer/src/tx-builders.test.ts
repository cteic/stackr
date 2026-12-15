import { hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import { deserializeTransaction, PayloadType } from '@stacks/transactions';
import { describe, expect, it } from 'vitest';

import { createSigner, type SecureStorage } from './signer.js';
import { buildUnsignedBtcPsbt, buildUnsignedStxTransfer } from './tx-builders.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const SAMPLE_TXID = '75ddabb27b8845f5247975c8a5ba7c6f336c4570708ebe230caf6db5217ae858';
const SAMPLE_TXID_2 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0';
const STX_RECIPIENT = 'SP3FGQ8Z7JY9BWYZ5WM53E0M9NK7WHJF0691NZ159';

function memoryStorage(): SecureStorage {
  const store = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(store.get(key) ?? null),
    set: (key, value) => {
      store.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
  };
}

async function initializedSigner() {
  const signer = createSigner(memoryStorage());
  await signer.initialize(TEST_MNEMONIC);
  return signer;
}

describe('buildUnsignedBtcPsbt', () => {
  it('round-trips through createSigner into a finalized Bitcoin transaction hex with change', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('btc', 0);
    const recipient = await signer.getAccount('btc', 1);

    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [
        { txid: SAMPLE_TXID, vout: 0, valueSats: 50_000n },
        { txid: SAMPLE_TXID_2, vout: 1, valueSats: 30_000n },
      ],
      senderXOnlyPublicKeyHex: sender.publicKey,
      recipientAddress: recipient.address,
      amountSats: 60_000n,
      changeAddress: sender.address,
      changeSats: 18_500n,
    });

    const signed = await signer.signTransaction('btc', 0, { psbtBase64 });
    expect(signed.kind).toBe('transaction');
    if (signed.kind === 'transaction') {
      expect(signed.encoding).toBe('hex');
      expect(signed.signedTransaction.length).toBeGreaterThan(0);

      const finalized = btc.Transaction.fromRaw(hex.decode(signed.signedTransaction));
      expect(finalized.isFinal).toBe(true);
      expect(finalized.inputsLength).toBe(2);
      expect(finalized.outputsLength).toBe(2);
      expect(finalized.getOutput(0).amount).toBe(60_000n);
      expect(finalized.getOutput(1).amount).toBe(18_500n);
    }
  });

  it('omits the change output when changeSats is zero', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('btc', 0);
    const recipient = await signer.getAccount('btc', 1);

    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid: SAMPLE_TXID, vout: 0, valueSats: 10_000n }],
      senderXOnlyPublicKeyHex: sender.publicKey,
      recipientAddress: recipient.address,
      amountSats: 8_890n,
      changeAddress: sender.address,
      changeSats: 0n,
    });

    const signed = await signer.signTransaction('btc', 0, { psbtBase64 });
    expect(signed.kind).toBe('transaction');
    if (signed.kind === 'transaction') {
      expect(signed.encoding).toBe('hex');
      const finalized = btc.Transaction.fromRaw(hex.decode(signed.signedTransaction));
      expect(finalized.isFinal).toBe(true);
      expect(finalized.outputsLength).toBe(1);
      expect(finalized.getOutput(0).amount).toBe(8_890n);
    }
  });

  it('rejects invalid inputs', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('btc', 0);
    const recipient = await signer.getAccount('btc', 1);

    // Empty UTXO list
    expect(() =>
      buildUnsignedBtcPsbt({
        inputs: [],
        senderXOnlyPublicKeyHex: sender.publicKey,
        recipientAddress: recipient.address,
        amountSats: 5_000n,
        changeAddress: sender.address,
        changeSats: 0n,
      })
    ).toThrow(/at least one/i);

    // Zero send amount
    expect(() =>
      buildUnsignedBtcPsbt({
        inputs: [{ txid: SAMPLE_TXID, vout: 0, valueSats: 10_000n }],
        senderXOnlyPublicKeyHex: sender.publicKey,
        recipientAddress: recipient.address,
        amountSats: 0n,
        changeAddress: sender.address,
        changeSats: 0n,
      })
    ).toThrow(/positive/i);

    // Negative change amount
    expect(() =>
      buildUnsignedBtcPsbt({
        inputs: [{ txid: SAMPLE_TXID, vout: 0, valueSats: 10_000n }],
        senderXOnlyPublicKeyHex: sender.publicKey,
        recipientAddress: recipient.address,
        amountSats: 5_000n,
        changeAddress: sender.address,
        changeSats: -1n,
      })
    ).toThrow(/non-negative/i);

    // Bad pubkey length (not 32 bytes / 64 hex chars)
    expect(() =>
      buildUnsignedBtcPsbt({
        inputs: [{ txid: SAMPLE_TXID, vout: 0, valueSats: 10_000n }],
        senderXOnlyPublicKeyHex: 'abcd',
        recipientAddress: recipient.address,
        amountSats: 5_000n,
        changeAddress: sender.address,
        changeSats: 0n,
      })
    ).toThrow(/64 hex/i);

    // Outputs exceed inputs
    expect(() =>
      buildUnsignedBtcPsbt({
        inputs: [{ txid: SAMPLE_TXID, vout: 0, valueSats: 10_000n }],
        senderXOnlyPublicKeyHex: sender.publicKey,
        recipientAddress: recipient.address,
        amountSats: 9_000n,
        changeAddress: sender.address,
        changeSats: 2_000n,
      })
    ).toThrow(/less than output/i);
  });
});

describe('buildUnsignedStxTransfer', () => {
  it('round-trips through createSigner into a deserializable signed Stacks transfer', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('stx', 0);

    const { transactionHex } = await buildUnsignedStxTransfer({
      senderPublicKeyHex: sender.publicKey,
      recipientAddress: STX_RECIPIENT,
      amountMicroStx: 1_500_000n,
      feeMicroStx: 200n,
      nonce: 7n,
      memo: 'stackr test',
    });

    const signed = await signer.signTransaction('stx', 0, { transactionHex });
    expect(signed.kind).toBe('transaction');
    if (signed.kind === 'transaction') {
      expect(signed.encoding).toBe('hex');
      expect(signed.signedTransaction.length).toBeGreaterThan(0);

      const parsed = deserializeTransaction(signed.signedTransaction);
      expect(parsed.payload.payloadType).toBe(PayloadType.TokenTransfer);
      if (parsed.payload.payloadType === PayloadType.TokenTransfer) {
        expect(parsed.payload.amount).toBe(1_500_000n);
        expect(parsed.payload.memo.content).toBe('stackr test');
      }
      expect(parsed.auth.spendingCondition.fee).toBe(200n);
      expect(parsed.auth.spendingCondition.nonce).toBe(7n);
      const condition = parsed.auth.spendingCondition;
      if ('signature' in condition) {
        expect(condition.signature.data).toMatch(/[1-9a-f]/);
      } else {
        throw new Error('expected a single-sig spending condition');
      }
    }
  });

  it('builds cleanly when memo is omitted', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('stx', 0);

    const { transactionHex } = await buildUnsignedStxTransfer({
      senderPublicKeyHex: sender.publicKey,
      recipientAddress: STX_RECIPIENT,
      amountMicroStx: 250_000n,
      feeMicroStx: 180n,
      nonce: 0n,
    });

    const signed = await signer.signTransaction('stx', 0, { transactionHex });
    expect(signed.kind).toBe('transaction');
    if (signed.kind === 'transaction') {
      const parsed = deserializeTransaction(signed.signedTransaction);
      expect(parsed.payload.payloadType).toBe(PayloadType.TokenTransfer);
    }
  });

  it('rejects invalid inputs', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('stx', 0);

    // Zero amount
    await expect(
      buildUnsignedStxTransfer({
        senderPublicKeyHex: sender.publicKey,
        recipientAddress: STX_RECIPIENT,
        amountMicroStx: 0n,
        feeMicroStx: 180n,
        nonce: 0n,
      })
    ).rejects.toThrow(/positive/i);

    // Negative fee
    await expect(
      buildUnsignedStxTransfer({
        senderPublicKeyHex: sender.publicKey,
        recipientAddress: STX_RECIPIENT,
        amountMicroStx: 1_000n,
        feeMicroStx: -1n,
        nonce: 0n,
      })
    ).rejects.toThrow(/non-negative/i);

    // Negative nonce
    await expect(
      buildUnsignedStxTransfer({
        senderPublicKeyHex: sender.publicKey,
        recipientAddress: STX_RECIPIENT,
        amountMicroStx: 1_000n,
        feeMicroStx: 180n,
        nonce: -1n,
      })
    ).rejects.toThrow(/non-negative/i);

    // Bad pubkey length (not 33-byte compressed key / 66 hex chars)
    await expect(
      buildUnsignedStxTransfer({
        senderPublicKeyHex: '02abcd',
        recipientAddress: STX_RECIPIENT,
        amountMicroStx: 1_000n,
        feeMicroStx: 180n,
        nonce: 0n,
      })
    ).rejects.toThrow(/66 hex/i);
  });
});
