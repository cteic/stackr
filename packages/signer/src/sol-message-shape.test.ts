import { utf8ToBytes } from '@noble/hashes/utils';
import {
  AddressLookupTableAccount,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionMessage,
} from '@solana/web3.js';
import { describe, expect, it } from 'vitest';

import { deriveAccount } from './derive.js';
import { signerErrorCodes } from './errors.js';
import { createSigner, type SecureStorage } from './signer.js';
import { isSolTransactionMessage } from './sol-message-shape.js';

const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BLOCKHASH = '11111111111111111111111111111111';
const payer = new PublicKey(deriveAccount(MNEMONIC, 'sol', 0).address);
const recipient = new PublicKey(deriveAccount(MNEMONIC, 'sol', 1).address);

function transfer() {
  return SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 1 });
}

/**
 * A one-instruction legacy message built from printable bytes only, so it is
 * also valid text: one signer, two accounts, a blockhash, and an instruction
 * that calls account 1 with account 0 and no data.
 */
function textThatIsATransaction(): string {
  const header = '\u0001\u0000\u0001';
  const accounts = `\u0002${'A'.repeat(32)}${'B'.repeat(32)}`;
  const blockhash = 'C'.repeat(32);
  const instructions = '\u0001\u0001\u0001\u0000\u0000';
  return `${header}${accounts}${blockhash}${instructions}`;
}

function memoryStorage(): SecureStorage {
  const map = new Map<string, string>();
  return {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
  };
}

describe('isSolTransactionMessage', () => {
  it('recognises a legacy transaction message', () => {
    const tx = new Transaction({ feePayer: payer, recentBlockhash: BLOCKHASH }).add(transfer());
    expect(isSolTransactionMessage(tx.serializeMessage())).toBe(true);
  });

  it('recognises a v0 message, with and without address table lookups', () => {
    const plain = new TransactionMessage({
      payerKey: payer,
      recentBlockhash: BLOCKHASH,
      instructions: [transfer()],
    }).compileToV0Message();
    expect(isSolTransactionMessage(plain.serialize())).toBe(true);

    const table = new AddressLookupTableAccount({
      key: new PublicKey(new Uint8Array(32).fill(7)),
      state: {
        deactivationSlot: BigInt('18446744073709551615'),
        lastExtendedSlot: 0,
        lastExtendedSlotStartIndex: 0,
        authority: undefined,
        addresses: [recipient],
      },
    });
    const withLookup = new TransactionMessage({
      payerKey: payer,
      recentBlockhash: BLOCKHASH,
      instructions: [transfer()],
    }).compileToV0Message([table]);
    expect(withLookup.addressTableLookups).toHaveLength(1);
    expect(isSolTransactionMessage(withLookup.serialize())).toBe(true);
  });

  it('recognises a transaction message that is also valid text', () => {
    expect(isSolTransactionMessage(utf8ToBytes(textThatIsATransaction()))).toBe(true);
  });

  it.each([
    'hello',
    'Sign in to Stackr\n\nnonce: 8f3a',
    '',
    'a'.repeat(5000),
    '{"domain":"stackr.ie","nonce":"1"}',
    `${textThatIsATransaction()} and more`,
  ])('leaves ordinary text alone: %j', (text) => {
    expect(isSolTransactionMessage(utf8ToBytes(text))).toBe(false);
  });
});

describe('signMessage on Solana', () => {
  it('refuses a message with the layout of a transaction, and signs ordinary text', async () => {
    const signer = createSigner(memoryStorage());
    await signer.initialize(MNEMONIC);

    await expect(signer.signMessage('sol', 0, textThatIsATransaction())).rejects.toMatchObject({
      code: signerErrorCodes.invalidMessage,
    });
    await expect(signer.signMessage('sol', 0, 'Sign in to Stackr')).resolves.toMatchObject({
      signature: expect.any(String),
    });
  });
});
