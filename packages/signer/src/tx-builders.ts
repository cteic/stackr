import { base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import { makeUnsignedSTXTokenTransfer, serializeTransaction } from '@stacks/transactions';

import { SignerError, signerErrorCodes } from './errors.js';

const HEX_32_BYTES = /^[0-9a-fA-F]{64}$/;
const COMPRESSED_PUBKEY_HEX = /^(?:02|03)[0-9a-fA-F]{64}$/;

export interface UnsignedBtcPsbtInput {
  txid: string;
  vout: number;
  valueSats: bigint;
}

export interface BuildUnsignedBtcPsbtParams {
  inputs: UnsignedBtcPsbtInput[];
  senderXOnlyPublicKeyHex: string;
  recipientAddress: string;
  amountSats: bigint;
  changeAddress: string;
  changeSats: bigint;
}

export interface UnsignedBtcPsbtResult {
  psbtBase64: string;
}

export interface BuildUnsignedStxTransferParams {
  senderPublicKeyHex: string;
  recipientAddress: string;
  amountMicroStx: bigint;
  feeMicroStx: bigint;
  nonce: bigint;
  memo?: string;
}

export interface UnsignedStxTransferResult {
  transactionHex: string;
}

/**
 * Build an unsigned BIP-86 P2TR (key-path) Bitcoin PSBT ready for
 * `signer.signTransaction('btc', index, { psbtBase64 })`.
 */
export function buildUnsignedBtcPsbt(params: BuildUnsignedBtcPsbtParams): UnsignedBtcPsbtResult {
  if (!Array.isArray(params.inputs) || params.inputs.length === 0) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'At least one BTC UTXO input is required'
    );
  }
  if (!HEX_32_BYTES.test(params.senderXOnlyPublicKeyHex)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'BTC sender x-only public key must be 32 bytes (64 hex characters)'
    );
  }
  if (params.amountSats <= 0n) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'BTC send amount must be positive');
  }
  if (params.changeSats < 0n) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'BTC change amount must be non-negative'
    );
  }
  if (params.recipientAddress.trim().length === 0) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'BTC recipient address is required');
  }
  if (params.changeSats > 0n && params.changeAddress.trim().length === 0) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'BTC change address is required');
  }

  let totalInputSats = 0n;
  for (const input of params.inputs) {
    if (!HEX_32_BYTES.test(input.txid)) {
      throw new SignerError(
        signerErrorCodes.invalidPayload,
        'BTC input txid must be 32 bytes (64 hex characters)'
      );
    }
    if (!Number.isInteger(input.vout) || input.vout < 0) {
      throw new SignerError(
        signerErrorCodes.invalidPayload,
        'BTC input vout must be a non-negative integer'
      );
    }
    if (input.valueSats <= 0n) {
      throw new SignerError(
        signerErrorCodes.invalidPayload,
        'BTC input value must be a positive satoshi amount'
      );
    }
    totalInputSats += input.valueSats;
  }

  if (totalInputSats < params.amountSats + params.changeSats) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'BTC total input value cannot be less than output amounts'
    );
  }

  let p2tr: { script: Uint8Array; tapInternalKey: Uint8Array };
  try {
    const internalKey = hex.decode(params.senderXOnlyPublicKeyHex.toLowerCase());
    p2tr = btc.p2tr(internalKey);
  } catch {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'BTC sender x-only public key is not a valid Schnorr public key'
    );
  }

  const tx = new btc.Transaction();
  for (const input of params.inputs) {
    tx.addInput({
      txid: input.txid.toLowerCase(),
      index: input.vout,
      witnessUtxo: {
        script: p2tr.script,
        amount: input.valueSats,
      },
      tapInternalKey: p2tr.tapInternalKey,
    });
  }

  try {
    tx.addOutputAddress(params.recipientAddress, params.amountSats);
  } catch {
    throw new SignerError(signerErrorCodes.invalidPayload, 'Invalid BTC recipient address');
  }

  if (params.changeSats > 0n) {
    try {
      tx.addOutputAddress(params.changeAddress, params.changeSats);
    } catch {
      throw new SignerError(signerErrorCodes.invalidPayload, 'Invalid BTC change address');
    }
  }

  return { psbtBase64: base64.encode(tx.toPSBT()) };
}

/**
 * Build an unsigned Stacks mainnet STX token transfer ready for
 * `signer.signTransaction('stx', index, { transactionHex })`.
 */
export async function buildUnsignedStxTransfer(
  params: BuildUnsignedStxTransferParams
): Promise<UnsignedStxTransferResult> {
  if (!COMPRESSED_PUBKEY_HEX.test(params.senderPublicKeyHex)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'STX sender public key must be a 33-byte compressed key (66 hex characters)'
    );
  }
  if (params.recipientAddress.trim().length === 0) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'STX recipient address is required');
  }
  if (params.amountMicroStx <= 0n) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'STX transfer amount must be positive');
  }
  if (params.feeMicroStx < 0n) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'STX transfer fee must be non-negative');
  }
  if (params.nonce < 0n) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'STX nonce must be non-negative');
  }

  try {
    const tx = await makeUnsignedSTXTokenTransfer({
      recipient: params.recipientAddress,
      amount: params.amountMicroStx,
      publicKey: params.senderPublicKeyHex.toLowerCase(),
      network: 'mainnet',
      fee: params.feeMicroStx,
      nonce: params.nonce,
      memo: params.memo ?? '',
    });
    return { transactionHex: serializeTransaction(tx) };
  } catch {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'Failed to build unsigned STX transfer transaction'
    );
  }
}
