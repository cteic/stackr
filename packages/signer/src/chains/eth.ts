import { secp256k1 } from '@noble/curves/secp256k1';
import { bytesToHex } from '@noble/hashes/utils';
import type { TypedDataDomain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { SignerError, signerErrorCodes } from '../errors.js';
import type {
  EthTransactionPayload,
  EthTypedDataPayload,
  SignMessageResult,
  SignTransactionResult,
} from '../payloads.js';

/**
 * Ethereum: address + EIP-191 message signing + EIP-712 typed-data signing +
 * EIP-1559 transaction signing via viem's account primitives (which are
 * themselves @noble-backed). The private key enters viem as hex; the buffer
 * the caller owns is wiped by the caller — nothing here retains it.
 */

type Hex = `0x${string}`;

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const BYTES32_HEX_RE = /^0x[0-9a-fA-F]{64}$/;

function isHex(value: string): value is Hex {
  return value.startsWith('0x');
}

function toHex(value: string): Hex {
  if (!isHex(value)) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'Expected 0x-prefixed hex');
  }
  return value;
}

function toEthAddress(value: string): Hex {
  if (!ETH_ADDRESS_RE.test(value) || !isHex(value)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'Expected a 20-byte 0x verifyingContract address'
    );
  }
  return value;
}

function toBytes32Hex(value: string): Hex {
  if (!BYTES32_HEX_RE.test(value) || !isHex(value)) {
    throw new SignerError(signerErrorCodes.invalidPayload, 'Expected a 32-byte 0x salt');
  }
  return value;
}

function accountFor(privateKey: Uint8Array) {
  return privateKeyToAccount(toHex(`0x${bytesToHex(privateKey)}`));
}

export function ethPublicParts(privateKey: Uint8Array): { address: string; publicKey: string } {
  return {
    address: accountFor(privateKey).address,
    publicKey: bytesToHex(secp256k1.getPublicKey(privateKey, true)),
  };
}

export async function signEthMessage(
  privateKey: Uint8Array,
  message: string
): Promise<SignMessageResult> {
  const account = accountFor(privateKey);
  const signature = await account.signMessage({ message });
  return { signature, publicKey: bytesToHex(secp256k1.getPublicKey(privateKey, true)) };
}

export async function signEthTypedData(
  privateKey: Uint8Array,
  payload: EthTypedDataPayload
): Promise<SignMessageResult> {
  const domain: TypedDataDomain = {
    ...(payload.domain.name !== undefined ? { name: payload.domain.name } : {}),
    ...(payload.domain.version !== undefined ? { version: payload.domain.version } : {}),
    ...(payload.domain.chainId !== undefined ? { chainId: payload.domain.chainId } : {}),
    ...(payload.domain.verifyingContract !== undefined
      ? { verifyingContract: toEthAddress(payload.domain.verifyingContract) }
      : {}),
    ...(payload.domain.salt !== undefined ? { salt: toBytes32Hex(payload.domain.salt) } : {}),
  };

  // Strip EIP712Domain when provided by dapps (eth_signTypedData_v4): viem
  // derives EIP712Domain from the validated `domain` object automatically.
  const types = Object.fromEntries(
    Object.entries(payload.types).filter(([typeName]) => typeName !== 'EIP712Domain')
  );

  if (payload.primaryType !== 'EIP712Domain' && !Object.hasOwn(types, payload.primaryType)) {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'EIP-712 primaryType is not defined in types'
    );
  }

  const account = accountFor(privateKey);
  let signature: Hex;
  try {
    signature = await account.signTypedData({
      domain,
      types,
      primaryType: payload.primaryType,
      message: payload.message,
    });
  } catch (error) {
    if (error instanceof SignerError) {
      throw error;
    }
    // Never forward raw library errors — they can echo payload field values or
    // internal signing details.
    throw new SignerError(signerErrorCodes.invalidPayload, 'Malformed EIP-712 typed-data payload');
  }

  return { signature, publicKey: bytesToHex(secp256k1.getPublicKey(privateKey, true)) };
}

export async function signEthTransaction(
  privateKey: Uint8Array,
  payload: EthTransactionPayload
): Promise<SignTransactionResult> {
  const account = accountFor(privateKey);
  const signedTransaction = await account.signTransaction({
    type: 'eip1559',
    chainId: payload.chainId,
    nonce: payload.nonce,
    to: payload.to === undefined ? undefined : toHex(payload.to),
    value: BigInt(payload.valueWei),
    data: payload.data === undefined ? undefined : toHex(payload.data),
    gas: BigInt(payload.gas),
    maxFeePerGas: BigInt(payload.maxFeePerGasWei),
    maxPriorityFeePerGas: BigInt(payload.maxPriorityFeePerGasWei),
  });
  return { kind: 'transaction', encoding: 'hex', signedTransaction };
}
