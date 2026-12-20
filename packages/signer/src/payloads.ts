import { z } from 'zod';

/**
 * Ingress schemas for `signTransaction` and `signTypedData` payloads. These
 * are the trust boundary between a connected dapp / the app UI and the signing
 * core: everything is validated before a key is ever derived.
 */

const decimalString = z.string().regex(/^\d+$/, 'expected a base-10 integer string');
const hexData = z.string().regex(/^0x(?:[0-9a-fA-F]{2})*$/, 'expected 0x-prefixed hex');
const ethAddress = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'expected a 20-byte 0x address');
const bytes32Hex = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'expected a 32-byte 0x hex string');
const MAX_UINT256 = (1n << 256n) - 1n;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const chainIdString = z
  .string()
  .regex(/^(?:\d+|0x[0-9a-fA-F]+)$/, 'expected a decimal or 0x-hex chainId string')
  .transform((value, ctx) => {
    const parsed = BigInt(value);
    if (parsed < 0n || parsed > MAX_UINT256) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'chainId exceeds uint256 range' });
      return z.NEVER;
    }
    return parsed <= MAX_SAFE_BIGINT ? Number(parsed) : parsed;
  });
const typedDataChainId = z.union([
  z.number().int().nonnegative().refine(Number.isSafeInteger, 'expected a safe integer'),
  z.bigint().min(0n).max(MAX_UINT256),
  chainIdString,
]);
const base64String = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'expected base64');
const hexString = z
  .string()
  .min(2)
  .regex(/^(?:0x)?(?:[0-9a-fA-F]{2})+$/, 'expected hex bytes');

/** One field entry inside an EIP-712 struct definition (`types[StructName]`). */
export const EthTypedDataFieldSchema = z
  .object({
    name: z.string().min(1),
    type: z.string().min(1),
  })
  .strict();

/** EIP-712 domain separator fields. All fields are optional per the spec. */
export const EthTypedDataDomainSchema = z
  .object({
    name: z.string().optional(),
    version: z.string().optional(),
    chainId: typedDataChainId.optional(),
    verifyingContract: ethAddress.optional(),
    salt: bytes32Hex.optional(),
  })
  .strict();

/**
 * EIP-712 typed-data payload (`eth_signTypedData_v4` and Hyperliquid L1/user
 * actions). `types` may include or omit `EIP712Domain`; the signer derives the
 * domain schema from `domain` automatically.
 */
export const EthTypedDataPayloadSchema = z
  .object({
    domain: EthTypedDataDomainSchema,
    types: z.record(z.string().min(1), z.array(EthTypedDataFieldSchema)),
    primaryType: z.string().min(1),
    message: z.record(z.string(), z.unknown()),
  })
  .strict();

/** EIP-1559 transaction request. Amounts travel as decimal strings (wei). */
export const EthTransactionPayloadSchema = z
  .object({
    chainId: z.number().int().positive(),
    nonce: z.number().int().nonnegative(),
    to: ethAddress.optional(),
    valueWei: decimalString.default('0'),
    data: hexData.optional(),
    gas: decimalString,
    maxFeePerGasWei: decimalString,
    maxPriorityFeePerGasWei: decimalString,
  })
  .strict();

/** A PSBT with the inputs this wallet should sign (taproot key-path). */
export const BtcTransactionPayloadSchema = z
  .object({
    psbtBase64: base64String,
    signAtIndex: z.array(z.number().int().nonnegative()).min(1).optional(),
    finalize: z.boolean().optional(),
  })
  .strict();

/** The serialized Solana transaction *message* bytes to sign. */
export const SolTransactionPayloadSchema = z
  .object({
    messageBase64: base64String,
    serializeTransaction: z.boolean().optional(),
  })
  .strict();

/** A serialized unsigned Stacks transaction (wire format hex). */
export const StxTransactionPayloadSchema = z.object({ transactionHex: hexString }).strict();

/** Serialized Sui `TransactionData` BCS bytes (the SDK's `tx.build()` output). */
export const SuiTransactionPayloadSchema = z.object({ txBytesBase64: base64String }).strict();

export type EthTypedDataField = z.infer<typeof EthTypedDataFieldSchema>;
export type EthTypedDataDomain = z.infer<typeof EthTypedDataDomainSchema>;
export type EthTypedDataPayload = z.infer<typeof EthTypedDataPayloadSchema>;
export type EthTransactionPayload = z.infer<typeof EthTransactionPayloadSchema>;
export type BtcTransactionPayload = z.infer<typeof BtcTransactionPayloadSchema>;
export type SolTransactionPayload = z.infer<typeof SolTransactionPayloadSchema>;
export type StxTransactionPayload = z.infer<typeof StxTransactionPayloadSchema>;
export type SuiTransactionPayload = z.infer<typeof SuiTransactionPayloadSchema>;

/** What signing produced: a full broadcastable transaction, or a detached signature. */
export type SignTransactionResult =
  | { kind: 'transaction'; encoding: 'hex' | 'psbt-base64' | 'base64'; signedTransaction: string }
  | { kind: 'signature'; encoding: 'base58' | 'sui-base64'; signature: string; publicKey: string };

export interface BtcSignMessageOptions {
  format?: 'bip340' | 'bip322';
}

export interface SignMessageResult {
  /** Chain-idiomatic encoding: eth 0x-hex (EIP-191 / EIP-712), btc hex (BIP-340) or base64 (BIP-322), sol base58, stx RSV hex, sui base64 wallet signature. */
  signature: string;
  /** Same encoding as `DerivedAccount.publicKey` (lowercase hex). */
  publicKey: string;
}
