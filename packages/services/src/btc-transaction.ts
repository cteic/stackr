import { z } from 'zod';
import type { BtcTransaction } from '@stackr/models';
import { BtcTransactionSchema, BtcTxidSchema } from '@stackr/models';
import { parseOrThrow } from './validate.js';

/**
 * Esplora REST API. Blockstream runs a public, keyless instance, so the browser
 * calls it directly: there is no secret to keep server-side. mempool.space
 * serves the same API shape, so swapping the base is a one-line change.
 */
const ESPLORA_API = 'https://blockstream.info/api';

/** Highest nSequence that still signals opt-in RBF under BIP 125 is 0xfffffffd. */
const RBF_SEQUENCE_CEILING = 0xfffffffe;

const TAPROOT_SCRIPT_TYPE = 'v1_p2tr';

/**
 * Ingress schema for Esplora's `GET /tx/:txid`. Private to this module so the
 * vendor shape never escapes the adapter. Only fields we read are modelled.
 */
const EsploraScriptSchema = z.object({
  scriptpubkey_type: z.string(),
  scriptpubkey_address: z.string().optional(),
  value: z.number(),
});

const EsploraTxSchema = z.object({
  txid: z.string(),
  version: z.number(),
  locktime: z.number(),
  size: z.number(),
  weight: z.number(),
  fee: z.number(),
  vin: z.array(
    z.object({
      txid: z.string(),
      vout: z.number(),
      prevout: EsploraScriptSchema.nullable(),
      witness: z.array(z.string()).optional(),
      is_coinbase: z.boolean(),
      sequence: z.number(),
    }),
  ),
  vout: z.array(EsploraScriptSchema),
  status: z.object({
    confirmed: z.boolean(),
    block_height: z.number().optional(),
    block_hash: z.string().optional(),
    block_time: z.number().optional(),
  }),
});

export type EsploraTx = z.infer<typeof EsploraTxSchema>;

function normalizeStatus(status: EsploraTx['status']): BtcTransaction['status'] {
  const { confirmed, block_height, block_hash, block_time } = status;
  if (
    confirmed &&
    block_height !== undefined &&
    block_hash !== undefined &&
    block_time !== undefined
  ) {
    return {
      confirmed: true,
      blockHeight: block_height,
      blockHash: block_hash,
      blockTime: new Date(block_time * 1000).toISOString(),
    };
  }
  return { confirmed: false };
}

/**
 * Map an Esplora transaction to the domain `BtcTransaction`. Pure (no network),
 * so the derived fields are unit-testable:
 *
 * - `vsize` is weight / 4 rounded up (BIP 141).
 * - `feeRate` is fee / vsize in sat/vB, the unit wallets and mempool.space quote.
 * - `rbf` is set when any input's nSequence is below 0xfffffffe (BIP 125).
 * - `segwit` is set when any input carries witness data.
 * - `taproot` is set when any spent or created output is a v1 (P2TR) script.
 */
export function normalizeBtcTransaction(tx: EsploraTx): BtcTransaction {
  const vsize = Math.ceil(tx.weight / 4);

  const inputs = tx.vin.map(vin => ({
    prevTxid: vin.is_coinbase ? '' : vin.txid,
    prevVout: vin.vout,
    address: vin.prevout?.scriptpubkey_address ?? null,
    value: vin.prevout?.value ?? null,
    scriptType: vin.prevout?.scriptpubkey_type ?? null,
    isCoinbase: vin.is_coinbase,
    sequence: vin.sequence,
    hasWitness: (vin.witness?.length ?? 0) > 0,
  }));

  const outputs = tx.vout.map((vout, index) => ({
    index,
    address: vout.scriptpubkey_address ?? null,
    value: vout.value,
    scriptType: vout.scriptpubkey_type,
  }));

  const taproot =
    inputs.some(i => i.scriptType === TAPROOT_SCRIPT_TYPE) ||
    outputs.some(o => o.scriptType === TAPROOT_SCRIPT_TYPE);

  return parseOrThrow(
    BtcTransactionSchema,
    {
      txid: tx.txid,
      version: tx.version,
      locktime: tx.locktime,
      size: tx.size,
      weight: tx.weight,
      vsize,
      fee: tx.fee,
      feeRate: tx.fee / vsize,
      inputs,
      outputs,
      status: normalizeStatus(tx.status),
      flags: {
        rbf: inputs.some(i => !i.isCoinbase && i.sequence < RBF_SEQUENCE_CEILING),
        segwit: inputs.some(i => i.hasWitness),
        taproot,
      },
    },
    'btc.fetchTransaction(egress)',
  );
}

/** Fetch one transaction by txid. Rejects a malformed txid before any network call. */
export async function fetchBtcTransaction(txid: string): Promise<BtcTransaction> {
  const id = parseOrThrow(BtcTxidSchema, txid, 'btc.fetchTransaction(txid)');
  const res = await fetch(`${ESPLORA_API}/tx/${id}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch BTC transaction: ${res.status} ${res.statusText}`);
  }
  const data = parseOrThrow(EsploraTxSchema, await res.json(), 'btc.fetchTransaction(ingress)');
  return normalizeBtcTransaction(data);
}

/**
 * Current chain tip height. Esplora does not return a confirmation count, so
 * the page derives it as `tip - blockHeight + 1`.
 */
export async function fetchBtcTipHeight(): Promise<number> {
  const res = await fetch(`${ESPLORA_API}/blocks/tip/height`);
  if (!res.ok) {
    throw new Error(`Failed to fetch BTC tip height: ${res.status} ${res.statusText}`);
  }
  return parseOrThrow(
    z.coerce.number().int().nonnegative(),
    (await res.text()).trim(),
    'btc.fetchTipHeight(ingress)',
  );
}

/** Secondary escape hatch: the same transaction on mempool.space. */
export function getMempoolTxUrl(txid: string): string {
  return `https://mempool.space/tx/${encodeURIComponent(txid)}`;
}
