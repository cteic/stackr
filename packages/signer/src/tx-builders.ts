import { concatBytes } from '@noble/hashes/utils';
import { base58, base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import { makeUnsignedSTXTokenTransfer, serializeTransaction } from '@stacks/transactions';

import { SignerError, signerErrorCodes } from './errors.js';
import type { EthTransactionPayload } from './payloads.js';

const HEX_32_BYTES = /^[0-9a-fA-F]{64}$/;
const COMPRESSED_PUBKEY_HEX = /^(?:02|03)[0-9a-fA-F]{64}$/;
const ETH_ADDRESS_HEX = /^0x[0-9a-fA-F]{40}$/;
const SOL_SYSTEM_PROGRAM_ID = '11111111111111111111111111111111';
const SOL_TRANSFER_INSTRUCTION_INDEX = 2;
const ETH_MAINNET_CHAIN_ID = 1;
const ETH_MIN_TRANSFER_GAS_LIMIT = 21_000n;
const MAX_UINT64 = (1n << 64n) - 1n;
/**
 * BIP-125 opt-in replace-by-fee. @scure/btc-signer defaults every input to
 * 0xffffffff (final, not replaceable), so a stuck send could never be bumped.
 */
export const BTC_RBF_SEQUENCE = 0xfffffffd;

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
  /** Refuse to build when inputs minus outputs (the miner fee) is above this. */
  maxFeeSats?: bigint;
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
  /** Refuse to build when the fee is above this, such as the fee the user approved. */
  maxFeeMicroStx?: bigint;
}

export interface UnsignedStxTransferResult {
  transactionHex: string;
}

export interface BuildUnsignedEthTransferParams {
  chainId?: number;
  nonce: number;
  recipientAddress: string;
  amountWei: bigint;
  gasLimit?: bigint;
  maxFeePerGasWei: bigint;
  maxPriorityFeePerGasWei: bigint;
}

export interface UnsignedEthTransferResult {
  payload: EthTransactionPayload;
  maxFeeWei: bigint;
}

export interface BuildUnsignedSolTransferParams {
  senderAddress: string;
  recipientAddress: string;
  amountLamports: bigint;
  recentBlockhash: string;
}

export interface UnsignedSolTransferResult {
  messageBase64: string;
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
  const feeSats = totalInputSats - params.amountSats - params.changeSats;
  if (params.maxFeeSats !== undefined && feeSats > params.maxFeeSats) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      `BTC fee of ${feeSats} sats is above the approved maximum of ${params.maxFeeSats} sats`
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
      sequence: BTC_RBF_SEQUENCE,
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
  if (params.maxFeeMicroStx !== undefined && params.feeMicroStx > params.maxFeeMicroStx) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      `STX fee of ${params.feeMicroStx} microSTX is above the approved maximum of ${params.maxFeeMicroStx}`
    );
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

/**
 * Build an unsigned EIP-1559 Type-2 Ethereum transfer payload ready for
 * `signer.signTransaction('eth', index, payload)`.
 */
export function buildUnsignedEthTransfer(
  params: BuildUnsignedEthTransferParams
): UnsignedEthTransferResult {
  const chainId = params.chainId ?? ETH_MAINNET_CHAIN_ID;
  const gasLimit = params.gasLimit ?? ETH_MIN_TRANSFER_GAS_LIMIT;
  const recipient = params.recipientAddress.trim();

  if (!Number.isInteger(chainId) || chainId <= 0 || !Number.isSafeInteger(chainId)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'ETH chainId must be a positive integer'
    );
  }
  if (!Number.isInteger(params.nonce) || params.nonce < 0 || !Number.isSafeInteger(params.nonce)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'ETH nonce must be a non-negative integer'
    );
  }
  if (!ETH_ADDRESS_HEX.test(recipient)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'ETH recipient address must be a 20-byte 0x-prefixed hex address'
    );
  }
  if (params.amountWei <= 0n) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'ETH transfer amount must be positive');
  }
  if (gasLimit < ETH_MIN_TRANSFER_GAS_LIMIT) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'ETH transfer gas limit must be at least 21000'
    );
  }
  if (params.maxPriorityFeePerGasWei < 0n) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'ETH maxPriorityFeePerGas must be non-negative'
    );
  }
  if (params.maxFeePerGasWei <= 0n) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'ETH maxFeePerGas must be positive');
  }
  if (params.maxFeePerGasWei < params.maxPriorityFeePerGasWei) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'ETH maxFeePerGas cannot be less than maxPriorityFeePerGas'
    );
  }

  return {
    payload: {
      chainId,
      nonce: params.nonce,
      to: recipient,
      valueWei: params.amountWei.toString(),
      gas: gasLimit.toString(),
      maxFeePerGasWei: params.maxFeePerGasWei.toString(),
      maxPriorityFeePerGasWei: params.maxPriorityFeePerGasWei.toString(),
    },
    maxFeeWei: gasLimit * params.maxFeePerGasWei,
  };
}

function decodeBase58Fixed32(value: string, label: string): Uint8Array {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new SignerError(signerErrorCodes.invalidPayload, `${label} is required`);
  }
  let decoded: Uint8Array;
  try {
    decoded = base58.decode(trimmed);
  } catch {
    throw new SignerError(signerErrorCodes.invalidPayload, `${label} must be valid base58`);
  }
  if (decoded.length !== 32) {
    throw new SignerError(signerErrorCodes.invalidPayload, `${label} must decode to 32 bytes`);
  }
  return decoded;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function encodeUint32LE(value: number): Uint8Array {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setUint32(0, value, true);
  return new Uint8Array(buffer);
}

function encodeUint64LE(value: bigint): Uint8Array {
  const buffer = new ArrayBuffer(8);
  new DataView(buffer).setBigUint64(0, value, true);
  return new Uint8Array(buffer);
}

/**
 * Build a compact Solana legacy message with a SystemProgram Transfer
 * instruction (program 11111111111111111111111111111111, instruction index 2,
 * u64 little-endian lamports) ready for
 * `signer.signTransaction('sol', index, { messageBase64, serializeTransaction: true })`.
 */
export function buildUnsignedSolTransfer(
  params: BuildUnsignedSolTransferParams
): UnsignedSolTransferResult {
  if (params.amountLamports <= 0n || params.amountLamports > MAX_UINT64) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'SOL transfer amount must be a positive uint64 lamport value'
    );
  }

  const senderBytes = decodeBase58Fixed32(params.senderAddress, 'SOL sender address');
  const recipientBytes = decodeBase58Fixed32(params.recipientAddress, 'SOL recipient address');
  const recentBlockhashBytes = decodeBase58Fixed32(params.recentBlockhash, 'SOL recent blockhash');
  const systemProgramBytes = decodeBase58Fixed32(SOL_SYSTEM_PROGRAM_ID, 'SOL system program ID');

  if (bytesEqual(recipientBytes, systemProgramBytes)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'SOL recipient address must not be the System Program ID'
    );
  }

  const isSelfTransfer = bytesEqual(senderBytes, recipientBytes);
  const accountKeys = isSelfTransfer
    ? [senderBytes, systemProgramBytes]
    : [senderBytes, recipientBytes, systemProgramBytes];
  const programIdIndex = isSelfTransfer ? 1 : 2;
  const accountIndexes = isSelfTransfer ? new Uint8Array([0, 0]) : new Uint8Array([0, 1]);

  const instructionData = concatBytes(
    encodeUint32LE(SOL_TRANSFER_INSTRUCTION_INDEX),
    encodeUint64LE(params.amountLamports)
  );

  // Solana legacy message header:
  // [numRequiredSignatures=1, numReadonlySignedAccounts=0, numReadonlyUnsignedAccounts=1]
  const header = new Uint8Array([1, 0, 1]);
  const messageBytes = concatBytes(
    header,
    new Uint8Array([accountKeys.length]),
    ...accountKeys,
    recentBlockhashBytes,
    new Uint8Array([1]),
    new Uint8Array([programIdIndex]),
    new Uint8Array([accountIndexes.length]),
    accountIndexes,
    new Uint8Array([instructionData.length]),
    instructionData
  );

  return { messageBase64: base64.encode(messageBytes) };
}
