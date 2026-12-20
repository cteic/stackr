import { z } from 'zod';

import { assertValidAddress } from './address-guard.js';
import {
  BTC_DUST_THRESHOLD_SATS,
  estimateTaprootVbytes,
  type BtcUtxo,
  type BtcUtxoSelection,
} from './btc-send.js';
import { parseOrThrow } from './validate.js';

const HEX_TXID_RE = /^[0-9a-fA-F]{64}$/;
const OUTPOINT_RE = /^[0-9a-fA-F]{64}:\d+$/;

const XVERSE_DEFAULT_BASE = 'https://api.secretkeylabs.io';
const XVERSE_MIN_PAGE_SIZE = 25;
const XVERSE_MAX_PAGE_SIZE = 60;
const XVERSE_DEFAULT_PAGE_SIZE = 50;
/**
 * 20 pages of up to 60 coins covers 1,200 UTXOs, far more than a personal
 * wallet holds. A larger address fails closed rather than waiting minutes.
 */
const MAX_INDEXER_PAGES = 20;
const DEFAULT_INDEXER_TIMEOUT_MS = 10_000;
/** One deadline for the whole paginated check, so a slow indexer cannot stall a send. */
const DEFAULT_INDEXER_TOTAL_DEADLINE_MS = 30_000;

async function fetchJsonWithDeadline(params: {
  fetchImpl: typeof fetch;
  url: string;
  headers?: Record<string, string>;
  timeoutMs: number;
}): Promise<{ ok: boolean; status: number; body: unknown }> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Bitcoin asset indexer timed out after ${params.timeoutMs}ms`));
  }, params.timeoutMs);

  try {
    const res = await params.fetchImpl(params.url, {
      ...(params.headers !== undefined ? { headers: params.headers } : {}),
      signal: controller.signal,
    });
    const body: unknown = await new Promise((resolve, reject) => {
      if (controller.signal.aborted) {
        reject(new Error(`Bitcoin asset indexer timed out after ${params.timeoutMs}ms`));
        return;
      }
      const onAbort = () => {
        reject(new Error(`Bitcoin asset indexer timed out after ${params.timeoutMs}ms`));
      };
      controller.signal.addEventListener('abort', onAbort, { once: true });
      res
        .json()
        .then((val) => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve(val);
        })
        .catch(() => {
          controller.signal.removeEventListener('abort', onAbort);
          if (timedOut) {
            reject(new Error(`Bitcoin asset indexer timed out after ${params.timeoutMs}ms`));
          } else {
            resolve(undefined);
          }
        });
    });
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

export interface BtcCoinAsset {
  kind: 'inscription' | 'rune';
  /** Stable identifier: inscription ID or `rune:<id>@<txid>:<vout>`. */
  id: string;
  label: string;
  amount?: string;
}

export interface IndexedUtxoAssets {
  outpoint: string;
  assets: BtcCoinAsset[];
}

export type UtxoIndexResult =
  | {
      status: 'verified';
      provider: 'xverse' | 'ord' | 'proxy';
      /** True when the provider also covers unconfirmed mempool outputs. */
      coversUnconfirmed: boolean;
      byOutpoint: ReadonlyMap<string, readonly BtcCoinAsset[]>;
    }
  | { status: 'unconfigured'; reason: string }
  | { status: 'failed'; reason: string };

/**
 * Provider-agnostic port for checking Bitcoin UTXOs for Ordinals inscriptions
 * and Runes. Implementations cover Xverse v2, a self-hosted `ord` server, and
 * Stackr's same-origin proxy route.
 */
export interface BtcUtxoAssetIndexer {
  readonly provider: 'xverse' | 'ord' | 'proxy' | 'none';
  fetchAddressUtxoAssets(address: string): Promise<UtxoIndexResult>;
}

export interface ProtectedBtcCoin {
  utxo: BtcUtxo;
  outpoint: string;
  assets: readonly BtcCoinAsset[];
  /** Assets on this coin that have NOT yet been unprotected by the user. */
  remainingProtectedAssets: readonly BtcCoinAsset[];
  reasons: readonly string[];
  /** True only when the indexer confirmed the coin's contents and it can be moved safely. */
  canMoveSafely: boolean;
}

export interface ClassifiedBtcUtxos {
  verificationStatus: 'verified' | 'unconfigured' | 'failed';
  verificationReason: string | null;
  /** Verified confirmed coins confirmed to carry zero inscriptions or runes. */
  cardinal: BtcUtxo[];
  /** Spendable coins for plain BTC sends (cardinal coins + coins whose every asset was explicitly unprotected). */
  spendable: BtcUtxo[];
  protected: ProtectedBtcCoin[];
}

export interface ProtectedCoinTransferSelection {
  /** Input 0 is always the protected coin; Inputs 1..N are verified cardinal fee coins. */
  inputs: BtcUtxo[];
  protectedCoin: BtcUtxo;
  feeInputs: BtcUtxo[];
  recipientAmountSats: bigint;
  feeSats: bigint;
  changeSats: bigint;
}

/**
 * Thrown when a plain BTC send cannot proceed because asset verification is
 * unavailable or failed. Callers must stop the send and never treat unknown
 * coins as empty.
 */
export class BtcAssetVerificationError extends Error {
  readonly status: 'unconfigured' | 'failed';

  constructor(status: 'unconfigured' | 'failed', reason: string) {
    super(
      `Stopped BTC send to protect potential Ordinals or Runes: ${reason}. Configure an indexer or move verified coins explicitly.`
    );
    this.name = 'BtcAssetVerificationError';
    this.status = status;
  }
}

export function formatOutpoint(txid: string, vout: number): string {
  return `${txid.toLowerCase()}:${vout}`;
}

export function makeRuneAssetId(runeId: string, outpoint: string): string {
  return `rune:${runeId}@${outpoint.toLowerCase()}`;
}

/**
 * Leather MIT invariant: a UTXO carrying one or more inscriptions or runes is
 * spendable as plain Bitcoin ONLY when EVERY asset on that coin has been
 * explicitly unprotected by the user.
 */
export function isCoinFullyUnprotected(
  assets: readonly BtcCoinAsset[],
  unprotectedAssetIds: ReadonlySet<string>
): boolean {
  if (assets.length === 0) return true;
  return assets.every((asset) => unprotectedAssetIds.has(asset.id));
}

// ---------------------------------------------------------------------------
// Xverse v2 UTXO indexer (`GET /v2/ordinals/address/{address}/utxo`)
// ---------------------------------------------------------------------------

const XverseInscriptionSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().optional(),
  contentType: z.string().optional(),
});

const XverseRuneSchema = z
  .object({
    runeId: z.string().min(1).optional(),
    id: z.string().min(1).optional(),
    runeName: z.string().min(1).optional(),
    spacedRune: z.string().min(1).optional(),
    name: z.string().min(1).optional(),
    amount: z.union([z.string(), z.number()]).optional(),
    symbol: z.string().optional(),
  })
  .refine(
    (rune) =>
      Boolean(
        rune.runeId?.trim() ||
        rune.id?.trim() ||
        rune.spacedRune?.trim() ||
        rune.runeName?.trim() ||
        rune.name?.trim()
      ),
    { message: 'Rune entry must include a distinct rune identifier or name' }
  );

const XverseUtxoItemSchema = z.object({
  txid: z.string().regex(HEX_TXID_RE),
  vout: z.number().int().nonnegative(),
  inscriptions: z.array(XverseInscriptionSchema),
  runes: z.array(XverseRuneSchema),
});

const XverseUtxoPageSchema = z.object({
  items: z.array(XverseUtxoItemSchema),
  total: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().optional(),
  offset: z.number().int().nonnegative().optional(),
});

function extractXverseAssets(
  item: z.infer<typeof XverseUtxoItemSchema>,
  outpoint: string
): BtcCoinAsset[] {
  const assets: BtcCoinAsset[] = [];

  for (const ins of item.inscriptions) {
    const label = ins.number !== undefined ? `Inscription #${ins.number}` : `Inscription ${ins.id}`;
    assets.push({ kind: 'inscription', id: ins.id, label });
  }

  for (const rune of item.runes) {
    const rawId =
      rune.runeId?.trim() ||
      rune.id?.trim() ||
      rune.spacedRune?.trim() ||
      rune.runeName?.trim() ||
      rune.name?.trim();
    if (!rawId) {
      throw new Error(`Missing rune identifier on ${outpoint}`);
    }
    const name = rune.spacedRune?.trim() || rune.runeName?.trim() || rune.name?.trim() || rawId;
    const amount = rune.amount !== undefined ? String(rune.amount) : undefined;
    const suffix =
      amount !== undefined ? ` (${amount}${rune.symbol ? ` ${rune.symbol}` : ''})` : '';
    assets.push({
      kind: 'rune',
      id: makeRuneAssetId(rawId, outpoint),
      label: `Rune ${name}${suffix}`,
      amount,
    });
  }

  return assets;
}

export function createXverseUtxoAssetIndexer(options: {
  apiKey: string | undefined;
  apiBase?: string;
  pageSize?: number;
  timeoutMs?: number;
  totalDeadlineMs?: number;
  fetchImpl?: typeof fetch;
}): BtcUtxoAssetIndexer {
  const apiBase = (options.apiBase ?? XVERSE_DEFAULT_BASE).replace(/\/+$/, '');
  const totalDeadlineMs = options.totalDeadlineMs ?? DEFAULT_INDEXER_TOTAL_DEADLINE_MS;
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_INDEXER_TIMEOUT_MS;
  const rawPageSize = options.pageSize ?? XVERSE_DEFAULT_PAGE_SIZE;
  const pageSize = Math.min(XVERSE_MAX_PAGE_SIZE, Math.max(XVERSE_MIN_PAGE_SIZE, rawPageSize));

  return {
    provider: 'xverse',
    async fetchAddressUtxoAssets(address: string): Promise<UtxoIndexResult> {
      assertValidAddress('btc', address);
      const apiKey = options.apiKey?.trim() ?? '';
      if (apiKey === '') {
        return {
          status: 'unconfigured',
          reason: 'XVERSE_API_KEY is not configured',
        };
      }

      const byOutpoint = new Map<string, BtcCoinAsset[]>();
      let offset = 0;
      const deadline = Date.now() + totalDeadlineMs;

      for (let page = 0; page < MAX_INDEXER_PAGES; page += 1) {
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          return {
            status: 'failed',
            reason: `Xverse UTXO check did not finish within ${totalDeadlineMs}ms`,
          };
        }
        let res: { ok: boolean; status: number; body: unknown };
        try {
          res = await fetchJsonWithDeadline({
            fetchImpl,
            url: `${apiBase}/v2/ordinals/address/${encodeURIComponent(address)}/utxo?offset=${offset}&limit=${pageSize}`,
            headers: { 'x-api-key': apiKey },
            timeoutMs: Math.min(timeoutMs, remainingMs),
          });
        } catch (err) {
          return {
            status: 'failed',
            reason: err instanceof Error ? err.message : 'Xverse UTXO request failed',
          };
        }

        if (!res.ok) {
          return {
            status: 'failed',
            reason: `Xverse UTXO check returned HTTP ${res.status}`,
          };
        }

        let parsed: z.infer<typeof XverseUtxoPageSchema>;
        try {
          parsed = parseOrThrow(
            XverseUtxoPageSchema,
            res.body,
            'xverse.fetchAddressUtxoAssets(ingress)'
          );
        } catch (err) {
          return {
            status: 'failed',
            reason: err instanceof Error ? err.message : 'Malformed Xverse UTXO response',
          };
        }

        for (const item of parsed.items) {
          const outpoint = formatOutpoint(item.txid, item.vout);
          if (byOutpoint.has(outpoint)) {
            return {
              status: 'failed',
              reason: `Duplicate outpoint ${outpoint} in Xverse UTXO response`,
            };
          }
          byOutpoint.set(outpoint, extractXverseAssets(item, outpoint));
        }

        offset += parsed.items.length;
        if (parsed.total !== undefined) {
          if (offset >= parsed.total) {
            return {
              status: 'verified',
              provider: 'xverse',
              coversUnconfirmed: false,
              byOutpoint,
            };
          }
          if (parsed.items.length === 0) {
            return {
              status: 'failed',
              reason: 'Xverse pagination ended before covering reported total UTXOs',
            };
          }
        } else {
          const effectiveLimit = parsed.limit ?? pageSize;
          if (parsed.items.length < effectiveLimit) {
            return {
              status: 'verified',
              provider: 'xverse',
              coversUnconfirmed: false,
              byOutpoint,
            };
          }
        }
      }

      return {
        status: 'failed',
        reason: 'Address has more UTXO pages than the safety cap allows; refusing partial result',
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Self-hosted `ord` server UTXO indexer (`GET /outputs/{address}`)
// ---------------------------------------------------------------------------

const OrdRuneEntrySchema = z.object({
  amount: z.union([z.number(), z.string()]),
  divisibility: z.number().int().nonnegative().optional(),
  symbol: z.string().nullable().optional(),
});

const OrdOutputItemSchema = z.object({
  outpoint: z.string().regex(OUTPOINT_RE),
  indexed: z.boolean(),
  inscriptions: z.array(z.string().min(1)),
  runes: z.record(z.string().min(1), OrdRuneEntrySchema),
});

const OrdOutputsResponseSchema = z.array(OrdOutputItemSchema);

export function createOrdUtxoAssetIndexer(options: {
  baseUrl: string | undefined;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): BtcUtxoAssetIndexer {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_INDEXER_TIMEOUT_MS;

  return {
    provider: 'ord',
    async fetchAddressUtxoAssets(address: string): Promise<UtxoIndexResult> {
      assertValidAddress('btc', address);
      const baseUrl = options.baseUrl?.trim().replace(/\/+$/, '') ?? '';
      if (baseUrl === '') {
        return {
          status: 'unconfigured',
          reason: 'ORD_API_URL is not configured',
        };
      }

      let res: { ok: boolean; status: number; body: unknown };
      try {
        res = await fetchJsonWithDeadline({
          fetchImpl,
          url: `${baseUrl}/outputs/${encodeURIComponent(address)}`,
          headers: { accept: 'application/json' },
          timeoutMs,
        });
      } catch (err) {
        return {
          status: 'failed',
          reason: err instanceof Error ? err.message : 'ord server request failed',
        };
      }

      if (!res.ok) {
        return {
          status: 'failed',
          reason: `ord server returned HTTP ${res.status}`,
        };
      }

      let rows: z.infer<typeof OrdOutputsResponseSchema>;
      try {
        rows = parseOrThrow(
          OrdOutputsResponseSchema,
          res.body,
          'ord.fetchAddressUtxoAssets(ingress)'
        );
      } catch (err) {
        return {
          status: 'failed',
          reason: err instanceof Error ? err.message : 'Malformed ord /outputs response',
        };
      }

      const byOutpoint = new Map<string, BtcCoinAsset[]>();
      for (const row of rows) {
        if (row.indexed === false) {
          return {
            status: 'failed',
            reason: 'ord server has not finished indexing all outputs for this address',
          };
        }

        const outpoint = row.outpoint.toLowerCase();
        if (byOutpoint.has(outpoint)) {
          return {
            status: 'failed',
            reason: `Duplicate outpoint ${outpoint} in ord /outputs response`,
          };
        }
        const assets: BtcCoinAsset[] = [];

        for (const id of row.inscriptions) {
          assets.push({ kind: 'inscription', id, label: `Inscription ${id}` });
        }

        for (const [runeName, info] of Object.entries(row.runes)) {
          const amount = String(info.amount);
          const symbolSuffix = info.symbol ? ` ${info.symbol}` : '';
          assets.push({
            kind: 'rune',
            id: makeRuneAssetId(runeName, outpoint),
            label: `Rune ${runeName} (${amount}${symbolSuffix})`,
            amount,
          });
        }

        byOutpoint.set(outpoint, assets);
      }

      return {
        status: 'verified',
        provider: 'ord',
        coversUnconfirmed: false,
        byOutpoint,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Same-origin proxy adapter (`/api/ordinals/{address}/utxos`)
// ---------------------------------------------------------------------------

const ProxyAssetSchema = z.object({
  kind: z.enum(['inscription', 'rune']),
  id: z.string().min(1),
  label: z.string().min(1),
  amount: z.string().optional(),
});

const ProxyUtxoResponseSchema = z.object({
  provider: z.enum(['xverse', 'ord']),
  coversUnconfirmed: z.boolean(),
  items: z.array(
    z.object({
      outpoint: z.string().regex(OUTPOINT_RE),
      assets: z.array(ProxyAssetSchema),
    })
  ),
});

const ProxyErrorBodySchema = z.object({
  error: z.string().optional(),
  configured: z.boolean().optional(),
});

export const ORDINALS_UTXOS_PROXY_PATH = '/api/ordinals';

export function createProxyUtxoAssetIndexer(options?: {
  basePath?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): BtcUtxoAssetIndexer {
  const basePath = (options?.basePath ?? ORDINALS_UTXOS_PROXY_PATH).replace(/\/+$/, '');
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_INDEXER_TIMEOUT_MS;

  return {
    provider: 'proxy',
    async fetchAddressUtxoAssets(address: string): Promise<UtxoIndexResult> {
      assertValidAddress('btc', address);
      let res: { ok: boolean; status: number; body: unknown };
      try {
        res = await fetchJsonWithDeadline({
          fetchImpl,
          url: `${basePath}/${encodeURIComponent(address)}/utxos`,
          timeoutMs,
        });
      } catch (err) {
        return {
          status: 'failed',
          reason: err instanceof Error ? err.message : 'Asset indexer proxy request failed',
        };
      }

      if (res.status === 503) {
        const body = ProxyErrorBodySchema.safeParse(res.body ?? {});
        if (body.success && body.data.configured === false) {
          return {
            status: 'unconfigured',
            reason: body.data.error ?? 'Bitcoin asset indexer is not configured',
          };
        }
        return {
          status: 'failed',
          reason: body.success && body.data.error ? body.data.error : 'Indexer unavailable (503)',
        };
      }

      if (!res.ok) {
        return {
          status: 'failed',
          reason: `Asset indexer proxy returned HTTP ${res.status}`,
        };
      }

      let parsed: z.infer<typeof ProxyUtxoResponseSchema>;
      try {
        parsed = parseOrThrow(
          ProxyUtxoResponseSchema,
          res.body,
          'proxy.fetchAddressUtxoAssets(ingress)'
        );
      } catch (err) {
        return {
          status: 'failed',
          reason: err instanceof Error ? err.message : 'Malformed asset indexer response',
        };
      }

      const byOutpoint = new Map<string, readonly BtcCoinAsset[]>();
      for (const item of parsed.items) {
        const key = item.outpoint.toLowerCase();
        if (byOutpoint.has(key)) {
          return {
            status: 'failed',
            reason: `Duplicate outpoint ${key} in asset indexer response`,
          };
        }
        byOutpoint.set(key, item.assets);
      }

      return {
        status: 'verified',
        provider: 'proxy',
        coversUnconfirmed: parsed.coversUnconfirmed,
        byOutpoint,
      };
    },
  };
}

export const unconfiguredUtxoAssetIndexer: BtcUtxoAssetIndexer = {
  provider: 'none',
  async fetchAddressUtxoAssets(address: string): Promise<UtxoIndexResult> {
    assertValidAddress('btc', address);
    return {
      status: 'unconfigured',
      reason: 'No Bitcoin asset indexer is configured (set ORD_API_URL or XVERSE_API_KEY)',
    };
  },
};

// ---------------------------------------------------------------------------
// Classification, verified plain-BTC coin selection, and 1-coin safe transfer
// ---------------------------------------------------------------------------

export function classifyBtcUtxos(params: {
  utxos: readonly BtcUtxo[];
  indexResult: UtxoIndexResult;
  unprotectedAssetIds?: ReadonlySet<string>;
}): ClassifiedBtcUtxos {
  const unprotected = params.unprotectedAssetIds ?? new Set<string>();

  if (params.indexResult.status !== 'verified') {
    const reason = params.indexResult.reason;
    return {
      verificationStatus: params.indexResult.status,
      verificationReason: reason,
      cardinal: [],
      spendable: [],
      protected: params.utxos.map((utxo) => ({
        utxo,
        outpoint: formatOutpoint(utxo.txid, utxo.vout),
        assets: [],
        remainingProtectedAssets: [],
        reasons: [`Asset check unavailable: ${reason}`],
        canMoveSafely: false,
      })),
    };
  }

  const cardinal: BtcUtxo[] = [];
  const spendable: BtcUtxo[] = [];
  const protectedCoins: ProtectedBtcCoin[] = [];

  for (const utxo of params.utxos) {
    const outpoint = formatOutpoint(utxo.txid, utxo.vout);

    if (!utxo.confirmed && !params.indexResult.coversUnconfirmed) {
      protectedCoins.push({
        utxo,
        outpoint,
        assets: [],
        remainingProtectedAssets: [],
        reasons: [
          'Unconfirmed coin: wait for 1 confirmation before spending so assets can be verified',
        ],
        canMoveSafely: false,
      });
      continue;
    }

    const assets = params.indexResult.byOutpoint.get(outpoint);
    if (assets === undefined) {
      protectedCoins.push({
        utxo,
        outpoint,
        assets: [],
        remainingProtectedAssets: [],
        reasons: [
          'Output not yet reported by the asset indexer: wait for indexer sync before spending',
        ],
        canMoveSafely: false,
      });
      continue;
    }

    if (assets.length === 0) {
      cardinal.push(utxo);
      spendable.push(utxo);
      continue;
    }

    if (isCoinFullyUnprotected(assets, unprotected)) {
      spendable.push(utxo);
      continue;
    }

    const remainingProtectedAssets = assets.filter((asset) => !unprotected.has(asset.id));
    protectedCoins.push({
      utxo,
      outpoint,
      assets,
      remainingProtectedAssets,
      reasons: remainingProtectedAssets.map((asset) => asset.label),
      canMoveSafely: true,
    });
  }

  return {
    verificationStatus: 'verified',
    verificationReason: null,
    cardinal,
    spendable,
    protected: protectedCoins,
  };
}

function estimateFeeSats(
  inputCount: number,
  outputCount: number,
  feeRateSatPerVbyte: number
): bigint {
  const vbytes = estimateTaprootVbytes(inputCount, outputCount);
  return BigInt(Math.ceil(vbytes * feeRateSatPerVbyte));
}

function formatSats(sats: bigint): string {
  return sats.toString().replace(/\B(?=(\d{3})+$)/g, ',');
}

/**
 * Select UTXOs for a plain BTC send ONLY from verified spendable coins.
 * Stops immediately if the asset indexer failed or is unconfigured.
 */
export function selectVerifiedBtcUtxos(params: {
  utxos: readonly BtcUtxo[];
  indexResult: UtxoIndexResult;
  amountSats: bigint;
  feeRateSatPerVbyte: number;
  unprotectedAssetIds?: ReadonlySet<string>;
}): BtcUtxoSelection {
  const { amountSats, feeRateSatPerVbyte } = params;
  if (amountSats <= 0n) {
    throw new Error('BTC send amount must be positive');
  }
  if (!Number.isFinite(feeRateSatPerVbyte) || feeRateSatPerVbyte <= 0) {
    throw new Error('BTC fee rate must be a positive number');
  }

  if (params.indexResult.status !== 'verified') {
    throw new BtcAssetVerificationError(params.indexResult.status, params.indexResult.reason);
  }

  const classified = classifyBtcUtxos({
    utxos: params.utxos,
    indexResult: params.indexResult,
    unprotectedAssetIds: params.unprotectedAssetIds,
  });

  const ordered = [...classified.spendable].sort((a, b) => {
    if (a.confirmed !== b.confirmed) return a.confirmed ? -1 : 1;
    if (b.valueSats > a.valueSats) return 1;
    if (b.valueSats < a.valueSats) return -1;
    return 0;
  });

  const selected: BtcUtxo[] = [];
  let totalInputSats = 0n;

  for (const utxo of ordered) {
    selected.push(utxo);
    totalInputSats += utxo.valueSats;

    const feeWithChange = estimateFeeSats(selected.length, 2, feeRateSatPerVbyte);
    if (totalInputSats >= amountSats + feeWithChange) {
      const rawChange = totalInputSats - amountSats - feeWithChange;
      if (rawChange >= BTC_DUST_THRESHOLD_SATS) {
        return {
          inputs: selected,
          totalInputSats,
          feeSats: feeWithChange,
          changeSats: rawChange,
        };
      }
      return {
        inputs: selected,
        totalInputSats,
        feeSats: totalInputSats - amountSats,
        changeSats: 0n,
      };
    }

    const feeWithoutChange = estimateFeeSats(selected.length, 1, feeRateSatPerVbyte);
    if (totalInputSats >= amountSats + feeWithoutChange) {
      return {
        inputs: selected,
        totalInputSats,
        feeSats: totalInputSats - amountSats,
        changeSats: 0n,
      };
    }
  }

  if (classified.protected.length > 0) {
    const heldSats = classified.protected.reduce((sum, item) => sum + item.utxo.valueSats, 0n);
    throw new Error(
      `Insufficient spendable BTC balance. ${formatSats(heldSats)} sats across ${classified.protected.length} protected coin(s) are held back for Ordinals, Runes, or pending confirmations.`
    );
  }
  throw new Error('Insufficient BTC balance');
}

/**
 * Select inputs for moving a single protected coin (Input 0 -> Output 0 with
 * its exact satoshi value preserved) while paying the entire miner fee from
 * separate verified cardinal coins (Inputs 1..N). Mirrors Leather's MIT
 * `selectTaprootInscriptionTransferCoins`.
 */
export function selectProtectedCoinTransferUtxos(params: {
  protectedCoin: BtcUtxo;
  cardinalUtxos: readonly BtcUtxo[];
  feeRateSatPerVbyte: number;
}): ProtectedCoinTransferSelection {
  const { protectedCoin, cardinalUtxos, feeRateSatPerVbyte } = params;

  if (protectedCoin.valueSats < BTC_DUST_THRESHOLD_SATS) {
    throw new Error('Protected coin value is below Bitcoin dust threshold');
  }
  if (!Number.isFinite(feeRateSatPerVbyte) || feeRateSatPerVbyte <= 0) {
    throw new Error('BTC fee rate must be a positive number');
  }

  const protectedKey = formatOutpoint(protectedCoin.txid, protectedCoin.vout);
  const eligibleFeeCoins = cardinalUtxos
    .filter(
      (utxo) =>
        utxo.confirmed &&
        formatOutpoint(utxo.txid, utxo.vout) !== protectedKey &&
        utxo.valueSats >= BTC_DUST_THRESHOLD_SATS
    )
    .sort((a, b) => {
      if (b.valueSats > a.valueSats) return 1;
      if (b.valueSats < a.valueSats) return -1;
      return 0;
    });

  const feeInputs: BtcUtxo[] = [];
  let totalFeeInputSats = 0n;

  for (const coin of eligibleFeeCoins) {
    feeInputs.push(coin);
    totalFeeInputSats += coin.valueSats;
    const totalInputsCount = 1 + feeInputs.length;

    const feeWithChange = estimateFeeSats(totalInputsCount, 2, feeRateSatPerVbyte);
    if (totalFeeInputSats >= feeWithChange) {
      const rawChange = totalFeeInputSats - feeWithChange;
      if (rawChange >= BTC_DUST_THRESHOLD_SATS) {
        return {
          inputs: [protectedCoin, ...feeInputs],
          protectedCoin,
          feeInputs,
          recipientAmountSats: protectedCoin.valueSats,
          feeSats: feeWithChange,
          changeSats: rawChange,
        };
      }
      return {
        inputs: [protectedCoin, ...feeInputs],
        protectedCoin,
        feeInputs,
        recipientAmountSats: protectedCoin.valueSats,
        feeSats: totalFeeInputSats,
        changeSats: 0n,
      };
    }

    const feeWithoutChange = estimateFeeSats(totalInputsCount, 1, feeRateSatPerVbyte);
    if (totalFeeInputSats >= feeWithoutChange) {
      return {
        inputs: [protectedCoin, ...feeInputs],
        protectedCoin,
        feeInputs,
        recipientAmountSats: protectedCoin.valueSats,
        feeSats: totalFeeInputSats,
        changeSats: 0n,
      };
    }
  }

  throw new Error(
    'Insufficient verified cardinal BTC to pay the network fee for moving this protected coin.'
  );
}
