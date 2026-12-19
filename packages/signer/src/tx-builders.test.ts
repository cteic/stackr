import { ed25519 } from '@noble/curves/ed25519';
import { hexToBytes } from '@noble/hashes/utils';
import { base58, base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import { PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { deserializeTransaction, PayloadType } from '@stacks/transactions';
import { parseTransaction, recoverTransactionAddress } from 'viem';
import { describe, expect, it } from 'vitest';

import { createSigner, type SecureStorage } from './signer.js';
import {
  buildUnsignedBtcPsbt,
  buildUnsignedEthTransfer,
  buildUnsignedSolTransfer,
  buildUnsignedStxTransfer,
} from './tx-builders.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const SAMPLE_TXID = '75ddabb27b8845f5247975c8a5ba7c6f336c4570708ebe230caf6db5217ae858';
const SAMPLE_TXID_2 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0';
const STX_RECIPIENT = 'SP3FGQ8Z7JY9BWYZ5WM53E0M9NK7WHJF0691NZ159';
const ETH_RECIPIENT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const SAMPLE_SOL_BLOCKHASH = '4vJ9JU1bJJE96FWSJKvHsmmFADCg4gpZQff4P3bkLKi';

function isEip1559SerializedHex(value: string): value is `0x02${string}` {
  return value.startsWith('0x02');
}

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

  it('signals replace-by-fee on every input so a stuck send can be bumped', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('btc', 0);
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [
        { txid: SAMPLE_TXID, vout: 0, valueSats: 50_000n },
        { txid: SAMPLE_TXID_2, vout: 1, valueSats: 30_000n },
      ],
      senderXOnlyPublicKeyHex: sender.publicKey,
      recipientAddress: sender.address,
      amountSats: 60_000n,
      changeAddress: sender.address,
      changeSats: 18_500n,
    });
    const tx = btc.Transaction.fromPSBT(base64.decode(psbtBase64));
    expect(tx.getInput(0).sequence).toBe(0xfffffffd);
    expect(tx.getInput(1).sequence).toBe(0xfffffffd);
  });

  it('refuses to build when the implied fee is above the approved maximum', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('btc', 0);
    const params = {
      inputs: [{ txid: SAMPLE_TXID, vout: 0, valueSats: 50_000n }],
      senderXOnlyPublicKeyHex: sender.publicKey,
      recipientAddress: sender.address,
      amountSats: 40_000n,
      changeAddress: sender.address,
      changeSats: 8_000n,
    };
    expect(() => buildUnsignedBtcPsbt({ ...params, maxFeeSats: 1_999n })).toThrow(
      /above the approved maximum/
    );
    expect(() => buildUnsignedBtcPsbt({ ...params, maxFeeSats: 2_000n })).not.toThrow();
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

describe('buildUnsignedEthTransfer', () => {
  it('round-trips through createSigner into a verifiable EIP-1559 raw transaction', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('eth', 0);

    const unsigned = buildUnsignedEthTransfer({
      nonce: 4,
      recipientAddress: ETH_RECIPIENT,
      amountWei: 250_000_000_000_000_000n,
      maxFeePerGasWei: 30_000_000_000n,
      maxPriorityFeePerGasWei: 1_500_000_000n,
    });

    expect(unsigned.maxFeeWei).toBe(21_000n * 30_000_000_000n);
    expect(unsigned.payload).toEqual({
      chainId: 1,
      nonce: 4,
      to: ETH_RECIPIENT,
      valueWei: '250000000000000000',
      gas: '21000',
      maxFeePerGasWei: '30000000000',
      maxPriorityFeePerGasWei: '1500000000',
    });

    const signed = await signer.signTransaction('eth', 0, unsigned.payload);
    const signedAgain = await signer.signTransaction('eth', 0, unsigned.payload);
    expect(signed).toEqual(signedAgain);
    expect(signed.kind).toBe('transaction');
    if (signed.kind === 'transaction') {
      expect(signed.encoding).toBe('hex');
      expect(signed.signedTransaction.startsWith('0x02')).toBe(true);
      if (!isEip1559SerializedHex(signed.signedTransaction)) {
        throw new Error('expected 0x02-prefixed signed ETH tx');
      }
      const parsed = parseTransaction(signed.signedTransaction);
      expect(parsed.type).toBe('eip1559');
      expect(parsed.chainId).toBe(1);
      expect(parsed.nonce).toBe(4);
      expect(parsed.to?.toLowerCase()).toBe(ETH_RECIPIENT.toLowerCase());
      expect(parsed.value).toBe(250_000_000_000_000_000n);
      expect(parsed.gas).toBe(21_000n);
      expect(parsed.maxFeePerGas).toBe(30_000_000_000n);
      expect(parsed.maxPriorityFeePerGas).toBe(1_500_000_000n);

      const recovered = await recoverTransactionAddress({
        serializedTransaction: signed.signedTransaction,
      });
      expect(recovered.toLowerCase()).toBe(sender.address.toLowerCase());
    }
  });

  it('rejects invalid EIP-1559 inputs', () => {
    expect(() =>
      buildUnsignedEthTransfer({
        chainId: 0,
        nonce: 0,
        recipientAddress: ETH_RECIPIENT,
        amountWei: 1n,
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: 1n,
      })
    ).toThrow(/chainId/i);

    expect(() =>
      buildUnsignedEthTransfer({
        nonce: -1,
        recipientAddress: ETH_RECIPIENT,
        amountWei: 1n,
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: 1n,
      })
    ).toThrow(/nonce/i);

    expect(() =>
      buildUnsignedEthTransfer({
        nonce: 0,
        recipientAddress: '0x1234',
        amountWei: 1n,
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: 1n,
      })
    ).toThrow(/recipient/i);

    expect(() =>
      buildUnsignedEthTransfer({
        nonce: 0,
        recipientAddress: ETH_RECIPIENT,
        amountWei: 0n,
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: 1n,
      })
    ).toThrow(/positive/i);

    expect(() =>
      buildUnsignedEthTransfer({
        nonce: 0,
        recipientAddress: ETH_RECIPIENT,
        amountWei: 1n,
        gasLimit: 20_999n,
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: 1n,
      })
    ).toThrow(/21000/);

    expect(() =>
      buildUnsignedEthTransfer({
        nonce: 0,
        recipientAddress: ETH_RECIPIENT,
        amountWei: 1n,
        maxFeePerGasWei: 10n,
        maxPriorityFeePerGasWei: -1n,
      })
    ).toThrow(/non-negative/i);

    expect(() =>
      buildUnsignedEthTransfer({
        nonce: 0,
        recipientAddress: ETH_RECIPIENT,
        amountWei: 1n,
        maxFeePerGasWei: 0n,
        maxPriorityFeePerGasWei: 0n,
      })
    ).toThrow(/maxFeePerGas must be positive/i);

    expect(() =>
      buildUnsignedEthTransfer({
        nonce: 0,
        recipientAddress: ETH_RECIPIENT,
        amountWei: 1n,
        maxFeePerGasWei: 5n,
        maxPriorityFeePerGasWei: 10n,
      })
    ).toThrow(/cannot be less than maxPriorityFeePerGas/i);
  });
});

describe('buildUnsignedStxTransfer max fee', () => {
  it('refuses a fee above the approved maximum', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('stx', 0);
    const params = {
      senderPublicKeyHex: sender.publicKey,
      recipientAddress: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      amountMicroStx: 1_000_000n,
      feeMicroStx: 500n,
      nonce: 0n,
    };
    await expect(buildUnsignedStxTransfer({ ...params, maxFeeMicroStx: 499n })).rejects.toThrow(
      /above the approved maximum/
    );
    await expect(
      buildUnsignedStxTransfer({ ...params, maxFeeMicroStx: 500n })
    ).resolves.toHaveProperty('transactionHex');
  });
});

describe('buildUnsignedSolTransfer', () => {
  it('builds exact legacy SystemProgram Transfer bytes and signs into a 215-byte wire transaction', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('sol', 0);
    const recipient = await signer.getAccount('sol', 1);
    const amountLamports = 1_500_000_000n;

    const { messageBase64 } = buildUnsignedSolTransfer({
      senderAddress: sender.address,
      recipientAddress: recipient.address,
      amountLamports,
      recentBlockhash: SAMPLE_SOL_BLOCKHASH,
    });

    const msg = base64.decode(messageBase64);
    expect(msg.length).toBe(150);
    // Header: 1 required sig, 0 readonly signed, 1 readonly unsigned (SystemProgram)
    expect(Array.from(msg.subarray(0, 4))).toEqual([1, 0, 1, 3]);
    expect(msg.subarray(4, 36)).toEqual(base58.decode(sender.address));
    expect(msg.subarray(36, 68)).toEqual(base58.decode(recipient.address));
    expect(msg.subarray(68, 100)).toEqual(new Uint8Array(32));
    expect(msg.subarray(100, 132)).toEqual(base58.decode(SAMPLE_SOL_BLOCKHASH));
    // 1 instruction, programIdIndex=2, 2 accounts [0, 1], 12 data bytes
    expect(Array.from(msg.subarray(132, 138))).toEqual([1, 2, 2, 0, 1, 12]);
    const dataView = new DataView(msg.buffer, msg.byteOffset + 138, 12);
    expect(dataView.getUint32(0, true)).toBe(2);
    expect(dataView.getBigUint64(4, true)).toBe(amountLamports);

    const signed = await signer.signTransaction('sol', 0, {
      messageBase64,
      serializeTransaction: true,
    });
    const signedAgain = await signer.signTransaction('sol', 0, {
      messageBase64,
      serializeTransaction: true,
    });
    expect(signed).toEqual(signedAgain);
    expect(signed.kind).toBe('transaction');
    if (signed.kind === 'transaction') {
      expect(signed.encoding).toBe('base64');
      const wire = base64.decode(signed.signedTransaction);
      expect(wire.length).toBe(215);
      expect(wire[0]).toBe(1);
      const signature = wire.subarray(1, 65);
      const wireMessage = wire.subarray(65);
      expect(wireMessage).toEqual(msg);
      expect(ed25519.verify(signature, wireMessage, hexToBytes(sender.publicKey))).toBe(true);
    }
  });

  it('matches the message bytes @solana/web3.js builds for the same transfer', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('sol', 0);
    const recipient = await signer.getAccount('sol', 1);
    const payer = new PublicKey(sender.address);
    const reference = new Transaction({
      feePayer: payer,
      recentBlockhash: SAMPLE_SOL_BLOCKHASH,
    }).add(
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: new PublicKey(recipient.address),
        lamports: 1_500_000_000n,
      })
    );

    const { messageBase64 } = buildUnsignedSolTransfer({
      senderAddress: sender.address,
      recipientAddress: recipient.address,
      amountLamports: 1_500_000_000n,
      recentBlockhash: SAMPLE_SOL_BLOCKHASH,
    });

    expect(messageBase64).toBe(base64.encode(reference.serializeMessage()));
  });

  it('rejects the System Program ID as the recipient', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('sol', 0);

    expect(() =>
      buildUnsignedSolTransfer({
        senderAddress: sender.address,
        recipientAddress: '11111111111111111111111111111111',
        amountLamports: 10_000n,
        recentBlockhash: SAMPLE_SOL_BLOCKHASH,
      })
    ).toThrow('SOL recipient address must not be the System Program ID');
  });

  it('deduplicates account keys on a self-transfer', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('sol', 0);

    const { messageBase64 } = buildUnsignedSolTransfer({
      senderAddress: sender.address,
      recipientAddress: sender.address,
      amountLamports: 10_000n,
      recentBlockhash: SAMPLE_SOL_BLOCKHASH,
    });

    const msg = base64.decode(messageBase64);
    expect(msg.length).toBe(118);
    expect(Array.from(msg.subarray(0, 4))).toEqual([1, 0, 1, 2]);
    // programIdIndex=1, accounts=[0, 0]
    expect(Array.from(msg.subarray(100, 106))).toEqual([1, 1, 2, 0, 0, 12]);

    const signed = await signer.signTransaction('sol', 0, {
      messageBase64,
      serializeTransaction: true,
    });
    expect(signed.kind).toBe('transaction');
  });

  it('refuses to serialize a Solana message whose fee payer belongs to another account', async () => {
    const signer = await initializedSigner();
    const foreign = await signer.getAccount('sol', 2);
    const recipient = await signer.getAccount('sol', 1);

    const { messageBase64 } = buildUnsignedSolTransfer({
      senderAddress: foreign.address,
      recipientAddress: recipient.address,
      amountLamports: 10_000n,
      recentBlockhash: SAMPLE_SOL_BLOCKHASH,
    });

    await expect(
      signer.signTransaction('sol', 0, { messageBase64, serializeTransaction: true })
    ).rejects.toMatchObject({ code: 'signing_failed' });
  });

  it('rejects invalid SOL transfer inputs', async () => {
    const signer = await initializedSigner();
    const sender = await signer.getAccount('sol', 0);
    const recipient = await signer.getAccount('sol', 1);

    expect(() =>
      buildUnsignedSolTransfer({
        senderAddress: sender.address,
        recipientAddress: recipient.address,
        amountLamports: 0n,
        recentBlockhash: SAMPLE_SOL_BLOCKHASH,
      })
    ).toThrow(/uint64/i);

    expect(() =>
      buildUnsignedSolTransfer({
        senderAddress: sender.address,
        recipientAddress: recipient.address,
        amountLamports: 1n << 64n,
        recentBlockhash: SAMPLE_SOL_BLOCKHASH,
      })
    ).toThrow(/uint64/i);

    expect(() =>
      buildUnsignedSolTransfer({
        senderAddress: '',
        recipientAddress: recipient.address,
        amountLamports: 1_000n,
        recentBlockhash: SAMPLE_SOL_BLOCKHASH,
      })
    ).toThrow(/required/i);

    expect(() =>
      buildUnsignedSolTransfer({
        senderAddress: sender.address,
        recipientAddress: '0xnotbase58',
        amountLamports: 1_000n,
        recentBlockhash: SAMPLE_SOL_BLOCKHASH,
      })
    ).toThrow(/valid base58/i);

    expect(() =>
      buildUnsignedSolTransfer({
        senderAddress: sender.address,
        recipientAddress: recipient.address,
        amountLamports: 1_000n,
        recentBlockhash: '1111',
      })
    ).toThrow(/32 bytes/i);
  });
});
