import { z } from 'zod';

/**
 * BtcTransaction: one on-chain Bitcoin transaction in full, as the detail page
 * renders it.
 *
 * `Transaction` (transaction.ts) is the flattened cross-chain feed row: one
 * direction, one amount, one counterparty. Bitcoin's UTXO model does not fit
 * that shape once you look closer: a transaction spends N inputs and creates M
 * outputs, and "what happened to my wallet" is the sum over both sides. This
 * schema keeps every input and output so the net effect can be derived for
 * whichever addresses the user watches.
 *
 * All amounts are integer satoshis. Bitcoin's total supply (2.1e15 sats) is
 * inside `Number.MAX_SAFE_INTEGER`, so plain numbers are exact.
 */

const SatsSchema = z.number().int().nonnegative();

/**
 * Script type as Esplora names it (`v0_p2wpkh`, `v1_p2tr`, `p2pkh`, …). Kept as
 * a free string: new script types appear with soft forks, and an unknown one
 * must not fail the whole page.
 */
const ScriptTypeSchema = z.string();

export const BtcTxInputSchema = z.object({
  /** The previous transaction whose output this input spends. Empty for coinbase. */
  prevTxid: z.string(),
  /** Index of the spent output in `prevTxid`. */
  prevVout: z.number().int().nonnegative(),
  /** Address of the spent output. Null for coinbase or non-standard scripts. */
  address: z.string().nullable(),
  /** Value of the spent output. Null for coinbase. */
  value: SatsSchema.nullable(),
  scriptType: ScriptTypeSchema.nullable(),
  isCoinbase: z.boolean(),
  /** nSequence. Values below 0xfffffffe signal opt-in RBF (BIP 125). */
  sequence: z.number().int().nonnegative(),
  /** True when the input carries witness data (SegWit or Taproot spend). */
  hasWitness: z.boolean(),
});

export type BtcTxInput = z.infer<typeof BtcTxInputSchema>;

export const BtcTxOutputSchema = z.object({
  /** Output index within this transaction. */
  index: z.number().int().nonnegative(),
  /** Destination address. Null for OP_RETURN and non-standard scripts. */
  address: z.string().nullable(),
  value: SatsSchema,
  scriptType: ScriptTypeSchema,
});

export type BtcTxOutput = z.infer<typeof BtcTxOutputSchema>;

export const BtcTxStatusSchema = z.discriminatedUnion('confirmed', [
  z.object({
    confirmed: z.literal(true),
    blockHeight: z.number().int().nonnegative(),
    blockHash: z.string(),
    blockTime: z.string().datetime(),
  }),
  z.object({ confirmed: z.literal(false) }),
]);

export type BtcTxStatus = z.infer<typeof BtcTxStatusSchema>;

export const BtcTxFlagsSchema = z.object({
  /** Opt-in replace-by-fee: at least one input signals BIP 125. */
  rbf: z.boolean(),
  /** At least one input spends with witness data. */
  segwit: z.boolean(),
  /** At least one input or output uses a Taproot (v1) script. */
  taproot: z.boolean(),
});

export type BtcTxFlags = z.infer<typeof BtcTxFlagsSchema>;

/** A txid is 32 bytes, shown as 64 lowercase hex characters. */
export const BtcTxidSchema = z.string().regex(/^[0-9a-f]{64}$/, 'Expected a 64-character hex txid');

export const BtcTransactionSchema = z.object({
  txid: BtcTxidSchema,
  version: z.number().int(),
  locktime: z.number().int().nonnegative(),
  /** Serialized size in bytes, witness included. */
  size: z.number().int().positive(),
  /** BIP 141 weight units. */
  weight: z.number().int().positive(),
  /** Virtual size: weight / 4, rounded up. The unit fee rates are quoted in. */
  vsize: z.number().int().positive(),
  /** Fee in sats. Zero for coinbase. */
  fee: SatsSchema,
  /** Fee rate in sat/vB. */
  feeRate: z.number().nonnegative(),
  inputs: z.array(BtcTxInputSchema),
  outputs: z.array(BtcTxOutputSchema),
  status: BtcTxStatusSchema,
  flags: BtcTxFlagsSchema,
});

export type BtcTransaction = z.infer<typeof BtcTransactionSchema>;
