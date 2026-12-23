import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils';
import { base58, base64 } from '@scure/base';

import { SignerError, signerErrorCodes } from '../errors.js';
import type {
  SignMessageResult,
  SignTransactionResult,
  SolTransactionPayload,
} from '../payloads.js';
import { isSolTransactionMessage } from '../sol-message-shape.js';

/**
 * Solana. The address IS the base58 ed25519 public key. Transactions are
 * signed as raw serialized *message* bytes (what `Transaction.serializeMessage`
 * / a v0 message's `serialize()` produces). By default the wallet returns a
 * detached signature mirroring the wallet-standard contract; when
 * `serializeTransaction` is true, it validates the single-signer legacy message
 * fee payer and returns a wire-serialized base64 transaction ready for RPC
 * `sendTransaction`.
 */

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function decodeBase64Message(encoded: string): Uint8Array {
  let decoded: Uint8Array;
  try {
    decoded = base64.decode(encoded);
  } catch {
    throw new SignerError(signerErrorCodes.invalidPayload, 'Invalid base64 Solana message bytes');
  }
  if (decoded.length === 0) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'Solana message bytes cannot be empty');
  }
  return decoded;
}

export function solPublicParts(privateKey: Uint8Array): { address: string; publicKey: string } {
  const publicKey = ed25519.getPublicKey(privateKey);
  return { address: base58.encode(publicKey), publicKey: bytesToHex(publicKey) };
}

export function signSolMessage(privateKey: Uint8Array, message: string): SignMessageResult {
  const messageBytes = utf8ToBytes(message);
  // Solana signs a message and a transaction the same way, so a message that
  // reads as a transaction would be a transaction signature nobody was shown.
  if (isSolTransactionMessage(messageBytes)) {
    throw new SignerError(
      signerErrorCodes.invalidMessage,
      'This Solana message has the layout of a transaction, so it cannot be signed as a message'
    );
  }
  const signature = ed25519.sign(messageBytes, privateKey);
  return {
    signature: base58.encode(signature),
    publicKey: bytesToHex(ed25519.getPublicKey(privateKey)),
  };
}

export function signSolTransaction(
  privateKey: Uint8Array,
  payload: SolTransactionPayload
): SignTransactionResult {
  const messageBytes = decodeBase64Message(payload.messageBase64);
  const publicKey = ed25519.getPublicKey(privateKey);

  if (payload.serializeTransaction === true) {
    const requiredSignatures = messageBytes[0];
    const accountCount = messageBytes[3];
    if (
      messageBytes.length < 36 ||
      requiredSignatures !== 1 ||
      accountCount === undefined ||
      accountCount < 1 ||
      accountCount >= 128
    ) {
      throw new SignerError(
        signerErrorCodes.invalidPayload,
        'Serialized Solana sends require a single-signer legacy message'
      );
    }
    const feePayerKey = messageBytes.subarray(4, 36);
    if (!bytesEqual(feePayerKey, publicKey)) {
      throw new SignerError(
        signerErrorCodes.signingFailed,
        'Solana transaction fee payer does not match this account'
      );
    }
    const signature = ed25519.sign(messageBytes, privateKey);
    const wireTransaction = concatBytes(new Uint8Array([1]), signature, messageBytes);
    return {
      kind: 'transaction',
      encoding: 'base64',
      signedTransaction: base64.encode(wireTransaction),
    };
  }

  const signature = ed25519.sign(messageBytes, privateKey);
  return {
    kind: 'signature',
    encoding: 'base58',
    signature: base58.encode(signature),
    publicKey: bytesToHex(publicKey),
  };
}
