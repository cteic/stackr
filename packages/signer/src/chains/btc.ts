import { schnorr } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils';
import { base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';

import { SignerError, signerErrorCodes } from '../errors.js';
import type {
  BtcTransactionPayload,
  SignMessageResult,
  SignTransactionResult,
} from '../payloads.js';

/**
 * Bitcoin taproot (BIP-86 / P2TR key-path). Addresses and PSBT signing via
 * @scure/btc-signer, which applies the BIP-341 output-key tweak internally.
 *
 * Message signing is a raw BIP-340 Schnorr signature over sha256(message)
 * with the untweaked internal key — verifiable against the account public
 * key, but NOT BIP-322; full BIP-322 support is tracked as a follow-up.
 */

export function btcXOnlyPublicKey(privateKey: Uint8Array): Uint8Array {
  return schnorr.getPublicKey(privateKey);
}

export function btcPublicParts(privateKey: Uint8Array): { address: string; publicKey: string } {
  const internalKey = btcXOnlyPublicKey(privateKey);
  const payment = btc.p2tr(internalKey);
  if (payment.address === undefined) {
    throw new SignerError(signerErrorCodes.derivationFailed, 'P2TR address derivation failed');
  }
  return { address: payment.address, publicKey: bytesToHex(internalKey) };
}

const BIP322_TAG_HASH = sha256(utf8ToBytes('BIP0322-signed-message'));
const ZERO_TXID = new Uint8Array(32);
const OP_RETURN_SCRIPT = new Uint8Array([0x6a]);

function bip322MessageHash(message: string): Uint8Array {
  return sha256(concatBytes(BIP322_TAG_HASH, BIP322_TAG_HASH, utf8ToBytes(message)));
}

function buildBip322ToSpendTxid(scriptPubKey: Uint8Array, message: string): Uint8Array {
  const msgHash = bip322MessageHash(message);
  const toSpendRaw = btc.RawTx.encode({
    version: 0,
    inputs: [
      {
        txid: ZERO_TXID,
        index: 0xffffffff,
        finalScriptSig: concatBytes(new Uint8Array([0x00, 0x20]), msgHash),
        sequence: 0,
      },
    ],
    outputs: [
      {
        amount: 0n,
        script: scriptPubKey,
      },
    ],
    lockTime: 0,
  });
  return sha256(sha256(toSpendRaw)).reverse();
}

export function signBtcMessage(privateKey: Uint8Array, message: string): SignMessageResult {
  const digest = sha256(utf8ToBytes(message));
  const signature = schnorr.sign(digest, privateKey);
  return {
    signature: bytesToHex(signature),
    publicKey: bytesToHex(btcXOnlyPublicKey(privateKey)),
  };
}

/**
 * BIP-0322 simple signature for P2TR (Taproot key-path) addresses.
 * Returns base64-encoded witness stack serialization verifiable against the
 * account's bc1p address.
 */
export function signBtcBip322Message(privateKey: Uint8Array, message: string): SignMessageResult {
  const internalKey = btcXOnlyPublicKey(privateKey);
  const payment = btc.p2tr(internalKey);
  const toSpendTxid = buildBip322ToSpendTxid(payment.script, message);

  const toSign = new btc.Transaction({ version: 0, lockTime: 0, allowUnknownOutputs: true });
  toSign.addInput({
    txid: toSpendTxid,
    index: 0,
    sequence: 0,
    witnessUtxo: { script: payment.script, amount: 0n },
    tapInternalKey: payment.tapInternalKey,
  });
  toSign.addOutput({ script: OP_RETURN_SCRIPT, amount: 0n });
  toSign.signIdx(privateKey, 0);
  toSign.finalizeIdx(0);

  const witness = toSign.getInput(0).finalScriptWitness;
  if (witness === undefined || witness.length === 0) {
    throw new SignerError(signerErrorCodes.signingFailed, 'BIP-322 witness generation failed');
  }
  return {
    signature: base64.encode(btc.RawWitness.encode(witness)),
    publicKey: bytesToHex(internalKey),
  };
}

/**
 * Verify a BIP-0322 simple signature for a mainnet P2TR (`bc1p...`) address.
 */
export function verifyBtcBip322Message(
  address: string,
  message: string,
  signatureBase64: string
): boolean {
  try {
    const decodedAddress = btc.Address().decode(address);
    if (decodedAddress.type !== 'tr') {
      return false;
    }
    const scriptPubKey = btc.OutScript.encode(decodedAddress);
    const witness = btc.RawWitness.decode(base64.decode(signatureBase64));
    if (witness.length !== 1) {
      return false;
    }
    const sigItem = witness[0];
    if (sigItem === undefined || (sigItem.length !== 64 && sigItem.length !== 65)) {
      return false;
    }
    let sighashType = btc.SigHash.DEFAULT;
    let sigBytes = sigItem;
    if (sigItem.length === 65) {
      const explicitFlag = sigItem[64];
      if (explicitFlag === undefined || explicitFlag === btc.SigHash.DEFAULT) {
        return false;
      }
      sighashType = explicitFlag;
      sigBytes = sigItem.subarray(0, 64);
    }

    const toSpendTxid = buildBip322ToSpendTxid(scriptPubKey, message);
    const toSign = new btc.Transaction({ version: 0, lockTime: 0, allowUnknownOutputs: true });
    toSign.addInput({
      txid: toSpendTxid,
      index: 0,
      sequence: 0,
      witnessUtxo: { script: scriptPubKey, amount: 0n },
    });
    toSign.addOutput({ script: OP_RETURN_SCRIPT, amount: 0n });
    const sighash = toSign.preimageWitnessV1(0, [scriptPubKey], sighashType, [0n]);
    return schnorr.verify(sigBytes, sighash, decodedAddress.pubkey);
  } catch {
    return false;
  }
}

export function signBtcTransaction(
  privateKey: Uint8Array,
  payload: BtcTransactionPayload
): SignTransactionResult {
  const transaction = btc.Transaction.fromPSBT(base64.decode(payload.psbtBase64));
  if (payload.signAtIndex !== undefined) {
    const seen = new Set<number>();
    for (const idx of payload.signAtIndex) {
      if (idx >= transaction.inputsLength) {
        throw new SignerError(
          signerErrorCodes.invalidPayload,
          `PSBT input index ${idx} is out of range`
        );
      }
      if (seen.has(idx)) continue;
      seen.add(idx);
      let signed = false;
      try {
        signed = transaction.signIdx(privateKey, idx);
      } catch {
        throw new SignerError(
          signerErrorCodes.signingFailed,
          `PSBT input ${idx} is not signable with this account`
        );
      }
      if (!signed) {
        throw new SignerError(
          signerErrorCodes.signingFailed,
          `PSBT input ${idx} is not signable with this account`
        );
      }
    }
  } else {
    try {
      transaction.sign(privateKey);
    } catch {
      throw new SignerError(
        signerErrorCodes.signingFailed,
        'No PSBT input is signable with this account'
      );
    }
  }

  if (payload.finalize === false) {
    return {
      kind: 'transaction',
      encoding: 'psbt-base64',
      signedTransaction: base64.encode(transaction.toPSBT()),
    };
  }

  try {
    transaction.finalize();
    return {
      kind: 'transaction',
      encoding: 'hex',
      signedTransaction: hex.encode(transaction.extract()),
    };
  } catch {
    // Other signers still need to act on this PSBT; hand back the updated PSBT.
    return {
      kind: 'transaction',
      encoding: 'psbt-base64',
      signedTransaction: base64.encode(transaction.toPSBT()),
    };
  }
}
