import type { Candle } from '@stackr/models';
import { CandleSchema } from '@stackr/models';
import { z } from 'zod';

import { safeFetch } from './fetch-wrapper.js';
import { parseOrThrow } from './validate.js';

/**
 * Keyless public market, orderbook, candle, and EVM account client for
 * Hyperliquid L1, plus canonical wire-action builders for non-custodial
 * EIP-712 order signing.
 */
export const HYPERLIQUID_INFO_URL = 'https://api.hyperliquid.xyz/info';
export const HYPERLIQUID_TESTNET_INFO_URL = 'https://api.hyperliquid-testnet.xyz/info';
export const HYPERLIQUID_EXCHANGE_URL = 'https://api.hyperliquid.xyz/exchange';
export const HYPERLIQUID_WS_URL = 'wss://api.hyperliquid.xyz/ws';

export type HyperliquidCandleInterval = '15m' | '1h' | '4h' | '1d';
export type HyperliquidTimeInForce = 'Gtc' | 'Ioc' | 'Alo';

const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

const DecimalStringSchema = z.string().regex(/^-?\d+(\.\d+)?$/);

const MetaUniverseItemSchema = z.object({
  name: z.string().min(1),
  szDecimals: z.number().int().nonnegative(),
  maxLeverage: z.number().positive(),
  isDelisted: z.boolean().optional(),
});

const AssetCtxSchema = z.object({
  funding: DecimalStringSchema,
  openInterest: DecimalStringSchema,
  prevDayPx: DecimalStringSchema,
  dayNtlVlm: DecimalStringSchema,
  markPx: DecimalStringSchema,
  midPx: DecimalStringSchema.nullable().optional(),
});

const MetaAndAssetCtxsResponseSchema = z.tuple([
  z.object({ universe: z.array(MetaUniverseItemSchema) }),
  z.array(AssetCtxSchema),
]);

const L2LevelSchema = z.object({
  px: DecimalStringSchema,
  sz: DecimalStringSchema,
  n: z.number().int().nonnegative(),
});

const L2BookResponseSchema = z.object({
  coin: z.string().min(1),
  time: z.number().int().nonnegative(),
  levels: z.tuple([z.array(L2LevelSchema), z.array(L2LevelSchema)]),
});

const CandleRowSchema = z.object({
  t: z.number().int().nonnegative(),
  o: DecimalStringSchema,
  h: DecimalStringSchema,
  l: DecimalStringSchema,
  c: DecimalStringSchema,
  v: DecimalStringSchema,
});

const CandleSnapshotResponseSchema = z.array(CandleRowSchema);

const LeverageSchema = z.object({
  type: z.enum(['cross', 'isolated']),
  value: z.number().positive(),
});

const AssetPositionSchema = z.object({
  position: z.object({
    coin: z.string().min(1),
    szi: DecimalStringSchema,
    entryPx: DecimalStringSchema.nullable().optional(),
    positionValue: DecimalStringSchema,
    unrealizedPnl: DecimalStringSchema,
    returnOnEquity: DecimalStringSchema,
    liquidationPx: DecimalStringSchema.nullable().optional(),
    marginUsed: DecimalStringSchema,
    leverage: LeverageSchema,
    maxLeverage: z.number().positive().optional(),
  }),
});

const ClearinghouseStateSchema = z.object({
  marginSummary: z.object({
    accountValue: DecimalStringSchema,
    totalNtlPos: DecimalStringSchema,
    totalMarginUsed: DecimalStringSchema,
  }),
  crossMarginSummary: z.object({ accountValue: DecimalStringSchema }).optional(),
  crossMaintenanceMarginUsed: DecimalStringSchema.optional(),
  withdrawable: DecimalStringSchema,
  assetPositions: z.array(AssetPositionSchema),
});

const OpenOrderRowSchema = z.object({
  coin: z.string().min(1),
  side: z.enum(['B', 'A']),
  limitPx: DecimalStringSchema,
  sz: DecimalStringSchema,
  oid: z.number().int().positive(),
  timestamp: z.number().int().nonnegative(),
  origSz: DecimalStringSchema.optional(),
});

const OpenOrdersResponseSchema = z.array(OpenOrderRowSchema);

export interface HyperliquidMarket {
  assetIndex: number;
  coin: string;
  maxLeverage: number;
  szDecimals: number;
  markPx: number;
  midPx: number | null;
  prevDayPx: number;
  change24hPct: number;
  fundingRateHourly: number;
  fundingRateAnnualizedPct: number;
  openInterestBase: number;
  openInterestUsd: number;
  volume24hUsd: number;
}

export interface HyperliquidOrderBookLevel {
  price: number;
  size: number;
  orders: number;
}

export interface HyperliquidOrderBook {
  coin: string;
  bids: HyperliquidOrderBookLevel[];
  asks: HyperliquidOrderBookLevel[];
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  midPrice: number | null;
  updatedAt: string;
}

export interface HyperliquidPosition {
  coin: string;
  side: 'long' | 'short';
  size: number;
  entryPx: number;
  positionValueUsd: number;
  unrealizedPnlUsd: number;
  returnOnEquityPct: number;
  liquidationPx: number | null;
  leverageValue: number;
  leverageType: 'cross' | 'isolated';
  /** The asset's leverage cap, which sets its maintenance margin. */
  maxLeverage?: number;
  marginUsedUsd: number;
}

export interface HyperliquidAccountState {
  address: string;
  accountValueUsd: number;
  totalMarginUsedUsd: number;
  totalNtlPosUsd: number;
  withdrawableUsd: number;
  /** Equity backing the cross positions only, without isolated margin. */
  crossAccountValueUsd?: number;
  crossMaintenanceMarginUsedUsd?: number;
  positions: HyperliquidPosition[];
}

export interface HyperliquidOpenOrder {
  oid: number;
  coin: string;
  side: 'buy' | 'sell';
  limitPx: number;
  size: number;
  origSize: number;
  timestamp: number;
}

export interface HyperliquidBuilderConfig {
  /** Lowercase 0x builder address receiving the fee. */
  b: string;
  /** Fee in tenths of a basis point (e.g. 50 = 5 bps = 0.05%). */
  f: number;
}

export interface HyperliquidLimitOrderInput {
  assetIndex: number;
  isBuy: boolean;
  limitPx: number;
  size: number;
  reduceOnly?: boolean;
  tif?: HyperliquidTimeInForce;
  builder?: HyperliquidBuilderConfig;
  /**
   * The market's size decimals. When set, size and price are rounded to
   * Hyperliquid's tick and lot rules; leave it out only for legacy callers.
   */
  szDecimals?: number;
  marketKind?: HyperliquidMarketKind;
}

export interface HyperliquidLimitOrderAction {
  type: 'order';
  orders: [
    {
      a: number;
      b: boolean;
      p: string;
      s: string;
      r: boolean;
      t: { limit: { tif: HyperliquidTimeInForce } };
    },
  ];
  grouping: 'na';
  builder?: HyperliquidBuilderConfig;
}

export interface HyperliquidCancelAction {
  type: 'cancel';
  cancels: [{ a: number; o: number }];
}

const DEFAULT_LOOKBACK_MS: Record<HyperliquidCandleInterval, number> = {
  '15m': 2 * 24 * 60 * 60 * 1000,
  '1h': 7 * 24 * 60 * 60 * 1000,
  '4h': 30 * 24 * 60 * 60 * 1000,
  '1d': 180 * 24 * 60 * 60 * 1000,
};

const HOURS_PER_YEAR = 24 * 365;

/**
 * Asset indexes differ between networks (BTC is 0 on Mainnet, 3 on Testnet), so
 * an order must be built from data read on the network that will execute it.
 */
export interface HyperliquidReadOptions {
  isTestnet?: boolean;
}

async function postHyperliquidInfo(
  body: Record<string, unknown>,
  options?: HyperliquidReadOptions
): Promise<unknown> {
  const url = options?.isTestnet === true ? HYPERLIQUID_TESTNET_INFO_URL : HYPERLIQUID_INFO_URL;
  const res = await safeFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

export async function fetchHyperliquidMarkets(
  options?: HyperliquidReadOptions
): Promise<HyperliquidMarket[]> {
  const payload = await postHyperliquidInfo({ type: 'metaAndAssetCtxs' }, options);
  const [meta, ctxs] = parseOrThrow(
    MetaAndAssetCtxsResponseSchema,
    payload,
    'hyperliquid.metaAndAssetCtxs(ingress)'
  );

  const count = Math.min(meta.universe.length, ctxs.length);
  const markets: HyperliquidMarket[] = [];

  for (let assetIndex = 0; assetIndex < count; assetIndex += 1) {
    const asset = meta.universe[assetIndex];
    const ctx = ctxs[assetIndex];
    if (asset === undefined || ctx === undefined || asset.isDelisted === true) continue;

    const markPx = Number.parseFloat(ctx.markPx);
    const prevDayPx = Number.parseFloat(ctx.prevDayPx);
    const midPx =
      ctx.midPx !== undefined && ctx.midPx !== null ? Number.parseFloat(ctx.midPx) : null;
    const fundingRateHourly = Number.parseFloat(ctx.funding);
    const openInterestBase = Number.parseFloat(ctx.openInterest);
    const volume24hUsd = Number.parseFloat(ctx.dayNtlVlm);
    const change24hPct = prevDayPx > 0 ? ((markPx - prevDayPx) / prevDayPx) * 100 : 0;

    markets.push({
      assetIndex,
      coin: asset.name,
      maxLeverage: asset.maxLeverage,
      szDecimals: asset.szDecimals,
      markPx,
      midPx,
      prevDayPx,
      change24hPct,
      fundingRateHourly,
      fundingRateAnnualizedPct: fundingRateHourly * HOURS_PER_YEAR * 100,
      openInterestBase,
      openInterestUsd: openInterestBase * markPx,
      volume24hUsd,
    });
  }

  return markets;
}

export async function fetchHyperliquidCandles(
  coin: string,
  interval: HyperliquidCandleInterval,
  lookbackMs: number = DEFAULT_LOOKBACK_MS[interval],
  options?: HyperliquidReadOptions
): Promise<Candle[]> {
  const endTime = Date.now();
  const startTime = Math.max(0, endTime - lookbackMs);
  const payload = await postHyperliquidInfo(
    {
      type: 'candleSnapshot',
      req: { coin: coin.trim().toUpperCase(), interval, startTime, endTime },
    },
    options
  );

  const rows = parseOrThrow(
    CandleSnapshotResponseSchema,
    payload,
    'hyperliquid.candleSnapshot(ingress)'
  );

  const candles = rows
    .map((row) => ({
      time: row.t,
      open: Number.parseFloat(row.o),
      high: Number.parseFloat(row.h),
      low: Number.parseFloat(row.l),
      close: Number.parseFloat(row.c),
      volume: Number.parseFloat(row.v),
    }))
    .sort((a, b) => a.time - b.time);

  return parseOrThrow(z.array(CandleSchema), candles, 'hyperliquid.candleSnapshot(egress)');
}

export async function fetchHyperliquidOrderBook(
  coin: string,
  options?: HyperliquidReadOptions
): Promise<HyperliquidOrderBook> {
  const payload = await postHyperliquidInfo(
    {
      type: 'l2Book',
      coin: coin.trim().toUpperCase(),
    },
    options
  );

  const parsed = parseOrThrow(L2BookResponseSchema, payload, 'hyperliquid.l2Book(ingress)');
  const bids = parsed.levels[0].map((level) => ({
    price: Number.parseFloat(level.px),
    size: Number.parseFloat(level.sz),
    orders: level.n,
  }));
  const asks = parsed.levels[1].map((level) => ({
    price: Number.parseFloat(level.px),
    size: Number.parseFloat(level.sz),
    orders: level.n,
  }));

  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const spread = bestBid !== null && bestAsk !== null ? bestAsk - bestBid : null;
  const midPrice = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;

  return {
    coin: parsed.coin,
    bids,
    asks,
    bestBid,
    bestAsk,
    spread,
    midPrice,
    updatedAt: new Date(parsed.time).toISOString(),
  };
}

export async function fetchHyperliquidAccount(
  address: string,
  options?: HyperliquidReadOptions
): Promise<HyperliquidAccountState> {
  const trimmed = address.trim();
  if (!EVM_ADDRESS_RE.test(trimmed)) {
    throw new Error('Hyperliquid account lookup requires a valid 0x EVM address');
  }

  const payload = await postHyperliquidInfo(
    {
      type: 'clearinghouseState',
      user: trimmed,
    },
    options
  );

  const parsed = parseOrThrow(
    ClearinghouseStateSchema,
    payload,
    'hyperliquid.clearinghouseState(ingress)'
  );

  const positions: HyperliquidPosition[] = [];
  for (const entry of parsed.assetPositions) {
    const pos = entry.position;
    const signedSize = Number.parseFloat(pos.szi);
    if (signedSize === 0) continue;

    positions.push({
      coin: pos.coin,
      side: signedSize > 0 ? 'long' : 'short',
      size: Math.abs(signedSize),
      entryPx:
        pos.entryPx !== undefined && pos.entryPx !== null ? Number.parseFloat(pos.entryPx) : 0,
      positionValueUsd: Number.parseFloat(pos.positionValue),
      unrealizedPnlUsd: Number.parseFloat(pos.unrealizedPnl),
      returnOnEquityPct: Number.parseFloat(pos.returnOnEquity) * 100,
      liquidationPx:
        pos.liquidationPx !== undefined && pos.liquidationPx !== null
          ? Number.parseFloat(pos.liquidationPx)
          : null,
      leverageValue: pos.leverage.value,
      leverageType: pos.leverage.type,
      ...(pos.maxLeverage !== undefined ? { maxLeverage: pos.maxLeverage } : {}),
      marginUsedUsd: Number.parseFloat(pos.marginUsed),
    });
  }

  return {
    address: trimmed,
    accountValueUsd: Number.parseFloat(parsed.marginSummary.accountValue),
    totalMarginUsedUsd: Number.parseFloat(parsed.marginSummary.totalMarginUsed),
    totalNtlPosUsd: Number.parseFloat(parsed.marginSummary.totalNtlPos),
    withdrawableUsd: Number.parseFloat(parsed.withdrawable),
    ...(parsed.crossMarginSummary !== undefined
      ? { crossAccountValueUsd: Number.parseFloat(parsed.crossMarginSummary.accountValue) }
      : {}),
    ...(parsed.crossMaintenanceMarginUsed !== undefined
      ? { crossMaintenanceMarginUsedUsd: Number.parseFloat(parsed.crossMaintenanceMarginUsed) }
      : {}),
    positions,
  };
}

const MaxBuilderFeeResponseSchema = z.number().int().nonnegative();

/**
 * The most a builder may charge this user, in tenths of a basis point, as
 * approved with `approveBuilderFee`. 0 means no approval: an order that names
 * this builder would be refused.
 */
export async function fetchHyperliquidMaxBuilderFee(
  user: string,
  builder: string,
  options?: HyperliquidReadOptions
): Promise<number> {
  const trimmedUser = user.trim();
  const trimmedBuilder = builder.trim();
  if (!EVM_ADDRESS_RE.test(trimmedUser) || !EVM_ADDRESS_RE.test(trimmedBuilder)) {
    throw new Error('Hyperliquid builder fee lookup requires valid 0x EVM addresses');
  }
  const payload = await postHyperliquidInfo(
    { type: 'maxBuilderFee', user: trimmedUser, builder: trimmedBuilder.toLowerCase() },
    options
  );
  return parseOrThrow(MaxBuilderFeeResponseSchema, payload, 'hyperliquid.maxBuilderFee(ingress)');
}

export async function fetchHyperliquidOpenOrders(
  address: string,
  options?: HyperliquidReadOptions
): Promise<HyperliquidOpenOrder[]> {
  const trimmed = address.trim();
  if (!EVM_ADDRESS_RE.test(trimmed)) {
    throw new Error('Hyperliquid open orders lookup requires a valid 0x EVM address');
  }

  const payload = await postHyperliquidInfo(
    {
      type: 'openOrders',
      user: trimmed,
    },
    options
  );

  const rows = parseOrThrow(OpenOrdersResponseSchema, payload, 'hyperliquid.openOrders(ingress)');

  return rows.map((row) => {
    const size = Number.parseFloat(row.sz);
    return {
      oid: row.oid,
      coin: row.coin,
      side: row.side === 'B' ? 'buy' : 'sell',
      limitPx: Number.parseFloat(row.limitPx),
      size,
      origSize: row.origSz !== undefined ? Number.parseFloat(row.origSz) : size,
      timestamp: row.timestamp,
    };
  });
}

/**
 * Format a positive finite number as Hyperliquid's canonical signing string
 * (plain decimal with no trailing fractional zeros or scientific notation).
 */
export function formatHyperliquidDecimal(value: number, maxDecimals = 8): string {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('Hyperliquid price and size must be finite positive numbers');
  }
  const fixed = value.toFixed(maxDecimals);
  const trimmed = fixed.replace(/\.?0+$/, '');
  return trimmed === '' ? '0' : trimmed;
}

export type HyperliquidMarketKind = 'perp' | 'spot';

/** Smallest order value, in USD, that Hyperliquid accepts on a perp market. */
export const HYPERLIQUID_MIN_ORDER_NOTIONAL_USD = 10;

/** Most decimals a perp price may carry before `szDecimals` is subtracted. */
export const HYPERLIQUID_PERP_MAX_PRICE_DECIMALS = 6;

const HYPERLIQUID_PRICE_SIG_FIGS = 5;
const HYPERLIQUID_MAX_DECIMALS: Record<HyperliquidMarketKind, number> = {
  perp: HYPERLIQUID_PERP_MAX_PRICE_DECIMALS,
  spot: 8,
};

interface ScaledDecimal {
  digits: bigint;
  scale: number;
}

/** Exact decimal expansion of a JS number's shortest round-trip form, with no float maths. */
function toScaledDecimal(value: number): ScaledDecimal {
  return parseScaledDecimal(String(value));
}

function parseScaledDecimal(text: string): ScaledDecimal {
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(text);
  if (match === null) {
    throw new Error('Hyperliquid price and size must be finite positive numbers');
  }
  const whole = match[1] ?? '0';
  const fraction = match[2] ?? '';
  const exponent = Number.parseInt(match[3] ?? '0', 10);
  const digits = BigInt(`${whole}${fraction}`);
  const scale = fraction.length - exponent;
  return scale >= 0 ? { digits, scale } : { digits: digits * 10n ** BigInt(-scale), scale: 0 };
}

function roundScaled(value: ScaledDecimal, decimals: number, mode: 'down' | 'half-up'): bigint {
  if (value.scale <= decimals) return value.digits * 10n ** BigInt(decimals - value.scale);
  const divisor = 10n ** BigInt(value.scale - decimals);
  const quotient = value.digits / divisor;
  const remainder = value.digits % divisor;
  return mode === 'half-up' && remainder * 2n >= divisor ? quotient + 1n : quotient;
}

function scaledToString(digits: bigint, decimals: number): string {
  if (decimals === 0) return digits.toString();
  const padded = digits.toString().padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

function assertSzDecimals(szDecimals: number, kind: HyperliquidMarketKind): void {
  if (
    !Number.isInteger(szDecimals) ||
    szDecimals < 0 ||
    szDecimals > HYPERLIQUID_MAX_DECIMALS[kind]
  ) {
    throw new Error('Hyperliquid szDecimals must be an integer within the market decimal limit');
  }
}

/**
 * Round an order size down to the asset's `szDecimals`, so an order never
 * asks for more than the user typed. A size that rounds to zero is refused.
 */
export function formatHyperliquidSize(size: number, szDecimals: number): string {
  if (!Number.isFinite(size) || size <= 0) {
    throw new Error('Hyperliquid price and size must be finite positive numbers');
  }
  assertSzDecimals(szDecimals, 'spot');
  const rounded = roundScaled(toScaledDecimal(size), szDecimals, 'down');
  if (rounded === 0n) {
    throw new Error(
      `Order size rounds to zero at this market's ${szDecimals} size decimals; enter a larger size`
    );
  }
  return scaledToString(rounded, szDecimals);
}

function allowedPriceDecimals(
  value: ScaledDecimal,
  szDecimals: number,
  kind: HyperliquidMarketKind
): number {
  const leadingDigitExponent = value.digits.toString().length - value.scale - 1;
  const sigFigDecimals = HYPERLIQUID_PRICE_SIG_FIGS - 1 - leadingDigitExponent;
  return Math.max(0, Math.min(sigFigDecimals, HYPERLIQUID_MAX_DECIMALS[kind] - szDecimals));
}

/**
 * Round a limit price to Hyperliquid's tick rule: at most 5 significant
 * figures and at most `6 - szDecimals` decimals for perps (`8 - szDecimals`
 * for spot). Integer prices are always valid, whatever their length.
 */
export function formatHyperliquidPrice(
  price: number,
  szDecimals: number,
  kind: HyperliquidMarketKind = 'perp'
): string {
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error('Hyperliquid price and size must be finite positive numbers');
  }
  assertSzDecimals(szDecimals, kind);
  const scaled = toScaledDecimal(price);
  const decimals = allowedPriceDecimals(scaled, szDecimals, kind);
  const rounded = roundScaled(scaled, decimals, 'half-up');
  if (rounded === 0n) {
    throw new Error('Order price rounds to zero at this market tick size');
  }
  return scaledToString(rounded, decimals);
}

/**
 * Decimal places the tick rule allows at `price` once it is rounded the way
 * `formatHyperliquidPrice` rounds it. A price column padded to this width
 * shows exactly the price an order at that level would carry.
 */
export function hyperliquidPriceDecimals(
  price: number,
  szDecimals: number,
  kind: HyperliquidMarketKind = 'perp'
): number {
  const rounded = parseScaledDecimal(formatHyperliquidPrice(price, szDecimals, kind));
  return allowedPriceDecimals(rounded, szDecimals, kind);
}

export function buildHyperliquidLimitOrderAction(
  input: HyperliquidLimitOrderInput
): HyperliquidLimitOrderAction {
  if (!Number.isInteger(input.assetIndex) || input.assetIndex < 0) {
    throw new Error('Hyperliquid assetIndex must be a non-negative integer');
  }

  const action: HyperliquidLimitOrderAction = {
    type: 'order',
    orders: [
      {
        a: input.assetIndex,
        b: input.isBuy,
        p:
          input.szDecimals === undefined
            ? formatHyperliquidDecimal(input.limitPx)
            : formatHyperliquidPrice(input.limitPx, input.szDecimals, input.marketKind),
        s:
          input.szDecimals === undefined
            ? formatHyperliquidDecimal(input.size)
            : formatHyperliquidSize(input.size, input.szDecimals),
        r: input.reduceOnly ?? false,
        t: { limit: { tif: input.tif ?? 'Gtc' } },
      },
    ],
    grouping: 'na',
  };

  if (input.builder !== undefined) {
    const addr = input.builder.b.trim();
    if (!EVM_ADDRESS_RE.test(addr)) {
      throw new Error('Hyperliquid builder address must be a valid 0x EVM address');
    }
    if (!Number.isInteger(input.builder.f) || input.builder.f < 0 || input.builder.f > 100) {
      throw new Error(
        'Hyperliquid builder fee must be an integer between 0 and 100 tenths of a bp'
      );
    }
    action.builder = { b: addr.toLowerCase(), f: input.builder.f };
  }

  return action;
}

export function buildHyperliquidCancelAction(input: {
  assetIndex: number;
  orderId: number;
}): HyperliquidCancelAction {
  if (!Number.isInteger(input.assetIndex) || input.assetIndex < 0) {
    throw new Error('Hyperliquid assetIndex must be a non-negative integer');
  }
  if (!Number.isInteger(input.orderId) || input.orderId <= 0) {
    throw new Error('Hyperliquid orderId must be a positive integer');
  }

  return {
    type: 'cancel',
    cancels: [{ a: input.assetIndex, o: input.orderId }],
  };
}
