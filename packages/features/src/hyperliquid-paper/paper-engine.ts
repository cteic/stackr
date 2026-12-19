/**
 * Platform-independent headless Hyperliquid paper trading engine.
 *
 * Uses synthetic USDC equity (default $100,000) priced against live Hyperliquid
 * mark prices. Zero real funds, zero wallet keys, 100% deterministic and
 * serializable so Web, Mobile, and Extension can all run identical paper demos.
 */

export const PAPER_DEFAULT_STARTING_EQUITY_USD = 100_000;
export const PAPER_TAKER_FEE_RATE = 0.00035; // 3.5 bps
export const PAPER_MAKER_FEE_RATE = 0.0001; // 1.0 bp
export const PAPER_MAINTENANCE_MARGIN_RATE = 0.005; // 0.5%

/** Max leverage assumed when a position predates per-asset tracking: Hyperliquid's highest tier. */
export const PAPER_DEFAULT_MAX_LEVERAGE = 50;

/**
 * Hyperliquid sets maintenance margin to half the initial margin at max
 * leverage, so 1 / (2 x maxLeverage): 1% at 50x, 2.5% at 20x, 16.7% at 3x.
 */
export function paperMaintenanceMarginRate(maxLeverage: number | undefined): number {
  const lev =
    maxLeverage !== undefined && Number.isFinite(maxLeverage) && maxLeverage >= 1
      ? maxLeverage
      : PAPER_DEFAULT_MAX_LEVERAGE;
  return 1 / (2 * lev);
}

/** Cash is money, so it is stored to the cent. */
function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface PaperPosition {
  coin: string;
  side: 'long' | 'short';
  size: number;
  entryPx: number;
  leverage: number;
  marginUsd: number;
  /** The market's max leverage at open; sets the maintenance margin. */
  maxLeverage?: number;
}

export interface PaperOpenOrder {
  oid: number;
  coin: string;
  side: 'buy' | 'sell';
  limitPx: number;
  size: number;
  leverage: number;
  reduceOnly: boolean;
  createdAt: string;
  maxLeverage?: number;
}

export interface PaperFill {
  id: string;
  coin: string;
  side: 'buy' | 'sell';
  /** `cancelled` records a resting order that could not fill; it moves no money. */
  kind: 'market' | 'limit' | 'close' | 'liquidation' | 'cancelled';
  price: number;
  size: number;
  feeUsd: number;
  realizedPnlUsd: number;
  timestamp: string;
  /** Why the order was cancelled, such as `cancelled: insufficient margin`. */
  note?: string;
}

export interface PaperAccountState {
  version: 1;
  startingEquityUsd: number;
  cashBalanceUsd: number;
  realizedPnlUsd: number;
  nextOid: number;
  positions: PaperPosition[];
  openOrders: PaperOpenOrder[];
  fills: PaperFill[];
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function parseOptionalMaxLeverage(value: unknown): { ok: true; value?: number } | { ok: false } {
  if (value === undefined) return { ok: true };
  return isPositiveFinite(value) && value >= 1 ? { ok: true, value } : { ok: false };
}

function parsePosition(value: unknown): PaperPosition | null {
  if (!isObjectRecord(value)) return null;
  const { coin, side, size, entryPx, leverage, marginUsd } = value;
  const maxLeverage = parseOptionalMaxLeverage(value.maxLeverage);
  if (!maxLeverage.ok) return null;
  if (
    typeof coin !== 'string' ||
    coin === '' ||
    (side !== 'long' && side !== 'short') ||
    !isPositiveFinite(size) ||
    !isPositiveFinite(entryPx) ||
    !isPositiveFinite(leverage) ||
    !isFiniteNumber(marginUsd) ||
    marginUsd < 0
  ) {
    return null;
  }
  return {
    coin,
    side,
    size,
    entryPx,
    leverage,
    marginUsd,
    ...(maxLeverage.value !== undefined ? { maxLeverage: maxLeverage.value } : {}),
  };
}

function parseOpenOrder(value: unknown): PaperOpenOrder | null {
  if (!isObjectRecord(value)) return null;
  const { oid, coin, side, limitPx, size, leverage, reduceOnly, createdAt } = value;
  const maxLeverage = parseOptionalMaxLeverage(value.maxLeverage);
  if (!maxLeverage.ok) return null;
  if (
    !isPositiveFinite(oid) ||
    !Number.isInteger(oid) ||
    typeof coin !== 'string' ||
    coin === '' ||
    (side !== 'buy' && side !== 'sell') ||
    !isPositiveFinite(limitPx) ||
    !isPositiveFinite(size) ||
    !isPositiveFinite(leverage) ||
    typeof reduceOnly !== 'boolean' ||
    typeof createdAt !== 'string'
  ) {
    return null;
  }
  return {
    oid,
    coin,
    side,
    limitPx,
    size,
    leverage,
    reduceOnly,
    createdAt,
    ...(maxLeverage.value !== undefined ? { maxLeverage: maxLeverage.value } : {}),
  };
}

function parseFill(value: unknown): PaperFill | null {
  if (!isObjectRecord(value)) return null;
  const { id, coin, side, kind, price, size, feeUsd, realizedPnlUsd, timestamp, note } = value;
  if (note !== undefined && typeof note !== 'string') return null;
  if (
    typeof id !== 'string' ||
    id === '' ||
    typeof coin !== 'string' ||
    coin === '' ||
    (side !== 'buy' && side !== 'sell') ||
    (kind !== 'market' &&
      kind !== 'limit' &&
      kind !== 'close' &&
      kind !== 'liquidation' &&
      kind !== 'cancelled') ||
    !isPositiveFinite(price) ||
    !isPositiveFinite(size) ||
    !isFiniteNumber(feeUsd) ||
    feeUsd < 0 ||
    !isFiniteNumber(realizedPnlUsd) ||
    typeof timestamp !== 'string'
  ) {
    return null;
  }
  return {
    id,
    coin,
    side,
    kind,
    price,
    size,
    feeUsd,
    realizedPnlUsd,
    timestamp,
    ...(note !== undefined ? { note } : {}),
  };
}

export interface PaperOrderRequest {
  coin: string;
  side: 'buy' | 'sell';
  orderType: 'market' | 'limit';
  size: number;
  limitPx?: number;
  leverage: number;
  maxLeverage?: number;
  reduceOnly?: boolean;
  tif?: 'Gtc' | 'Ioc' | 'Alo';
}

export interface PaperPositionView {
  coin: string;
  side: 'long' | 'short';
  size: number;
  entryPx: number;
  markPx: number;
  notionalUsd: number;
  marginUsd: number;
  leverage: number;
  unrealizedPnlUsd: number;
  roePct: number;
  liquidationPx: number | null;
  /**
   * True when no live mark price was available: markPx falls back to entry,
   * unrealised P&L reads 0 and liquidation is not checked.
   */
  markUnavailable: boolean;
}

export interface PaperAccountSummary {
  accountValueUsd: number;
  cashBalanceUsd: number;
  availableMarginUsd: number;
  totalMarginUsedUsd: number;
  totalNotionalUsd: number;
  totalUnrealizedPnlUsd: number;
  totalRealizedPnlUsd: number;
  positions: PaperPositionView[];
  /** True when any position is valued without a live mark; show a stale-price notice. */
  markPricesStale: boolean;
  markUnavailableCoins: string[];
}

export type PaperOrderOutcome =
  | { ok: true; status: 'filled'; state: PaperAccountState; fill: PaperFill }
  | { ok: true; status: 'resting'; state: PaperAccountState; order: PaperOpenOrder }
  | { ok: false; error: string };

export function createInitialPaperAccount(
  startingEquityUsd: number = PAPER_DEFAULT_STARTING_EQUITY_USD
): PaperAccountState {
  const safeStart =
    Number.isFinite(startingEquityUsd) && startingEquityUsd > 0
      ? startingEquityUsd
      : PAPER_DEFAULT_STARTING_EQUITY_USD;
  return {
    version: 1,
    startingEquityUsd: safeStart,
    cashBalanceUsd: roundCents(safeStart),
    realizedPnlUsd: 0,
    nextOid: 1,
    positions: [],
    openOrders: [],
    fills: [],
  };
}

function parseStoredPaperAccount(raw: string): PaperAccountState | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!isObjectRecord(data)) return null;
    const {
      version,
      startingEquityUsd,
      cashBalanceUsd,
      realizedPnlUsd,
      nextOid,
      positions,
      openOrders,
      fills,
    } = data;
    if (
      version !== 1 ||
      !isPositiveFinite(startingEquityUsd) ||
      !isFiniteNumber(cashBalanceUsd) ||
      !isFiniteNumber(realizedPnlUsd) ||
      !isPositiveFinite(nextOid) ||
      !Number.isInteger(nextOid) ||
      !Array.isArray(positions) ||
      !Array.isArray(openOrders) ||
      !Array.isArray(fills)
    ) {
      return null;
    }

    const parsedPositions: PaperPosition[] = [];
    for (const item of positions) {
      const p = parsePosition(item);
      if (p === null) return null;
      parsedPositions.push(p);
    }

    const parsedOrders: PaperOpenOrder[] = [];
    for (const item of openOrders) {
      const o = parseOpenOrder(item);
      if (o === null) return null;
      parsedOrders.push(o);
    }

    const parsedFills: PaperFill[] = [];
    for (const item of fills) {
      const f = parseFill(item);
      if (f === null) return null;
      parsedFills.push(f);
    }

    return {
      version: 1,
      startingEquityUsd,
      cashBalanceUsd: Math.max(0, cashBalanceUsd),
      realizedPnlUsd,
      nextOid,
      positions: parsedPositions,
      openOrders: parsedOrders,
      fills: parsedFills,
    };
  } catch {
    return null;
  }
}

export interface PaperAccountParseResult {
  state: PaperAccountState;
  /** True when stored state existed but was unreadable, so a fresh account replaced it. */
  reset: boolean;
}

/** Parse stored paper state and say whether it had to be replaced. */
export function parsePaperAccountStateResult(raw: string | null): PaperAccountParseResult {
  if (raw === null || raw.trim() === '') {
    return { state: createInitialPaperAccount(), reset: false };
  }
  const parsed = parseStoredPaperAccount(raw);
  if (parsed === null) return { state: createInitialPaperAccount(), reset: true };
  return { state: parsed, reset: false };
}

export function parsePaperAccountState(raw: string | null): PaperAccountState {
  return parsePaperAccountStateResult(raw).state;
}

export function computePositionUnrealizedPnl(position: PaperPosition, markPx: number): number {
  const delta = position.side === 'long' ? markPx - position.entryPx : position.entryPx - markPx;
  return delta * position.size;
}

export function computePositionLiquidationPx(position: PaperPosition): number | null {
  if (position.size <= 0 || position.entryPx <= 0) return null;
  const maintenanceMarginUsd =
    position.entryPx * position.size * paperMaintenanceMarginRate(position.maxLeverage);
  const bufferUsd = Math.max(0, position.marginUsd - maintenanceMarginUsd);
  const priceMove = bufferUsd / position.size;
  const liq =
    position.side === 'long' ? position.entryPx - priceMove : position.entryPx + priceMove;
  return liq > 0 ? liq : null;
}

export function derivePaperAccountSummary(
  state: PaperAccountState,
  markPricesByCoin: ReadonlyMap<string, number>
): PaperAccountSummary {
  let totalMarginUsedUsd = 0;
  let totalNotionalUsd = 0;
  let totalUnrealizedPnlUsd = 0;

  const markUnavailableCoins: string[] = [];
  const positions: PaperPositionView[] = state.positions.map((pos) => {
    const liveMark = markPricesByCoin.get(pos.coin);
    const markUnavailable = liveMark === undefined || !Number.isFinite(liveMark) || liveMark <= 0;
    if (markUnavailable) markUnavailableCoins.push(pos.coin);
    const markPx = markUnavailable ? pos.entryPx : liveMark;
    const notionalUsd = pos.size * markPx;
    const unrealizedPnlUsd = computePositionUnrealizedPnl(pos, markPx);
    const roePct = pos.marginUsd > 0 ? (unrealizedPnlUsd / pos.marginUsd) * 100 : 0;

    totalMarginUsedUsd += pos.marginUsd;
    totalNotionalUsd += notionalUsd;
    totalUnrealizedPnlUsd += unrealizedPnlUsd;

    return {
      coin: pos.coin,
      side: pos.side,
      size: pos.size,
      entryPx: pos.entryPx,
      markPx,
      notionalUsd,
      marginUsd: pos.marginUsd,
      leverage: pos.leverage,
      unrealizedPnlUsd,
      roePct,
      liquidationPx: computePositionLiquidationPx(pos),
      markUnavailable,
    };
  });

  const accountValueUsd = state.cashBalanceUsd + totalMarginUsedUsd + totalUnrealizedPnlUsd;
  const availableMarginUsd = Math.max(0, state.cashBalanceUsd + Math.min(0, totalUnrealizedPnlUsd));

  return {
    accountValueUsd,
    cashBalanceUsd: state.cashBalanceUsd,
    availableMarginUsd,
    totalMarginUsedUsd,
    totalNotionalUsd,
    totalUnrealizedPnlUsd,
    totalRealizedPnlUsd: state.realizedPnlUsd,
    positions,
    markPricesStale: markUnavailableCoins.length > 0,
    markUnavailableCoins,
  };
}

function executeFill(params: {
  state: PaperAccountState;
  coin: string;
  side: 'buy' | 'sell';
  size: number;
  fillPx: number;
  leverage: number;
  maxLeverage?: number;
  kind: PaperFill['kind'];
  feeRate: number;
  reduceOnly: boolean;
  nowIso: string;
}):
  | { ok: true; state: PaperAccountState; fill: PaperFill }
  | { ok: false; error: string; reason: 'insufficient-margin' | 'reduce-only' } {
  const { state, coin, side, size, fillPx, leverage, kind, feeRate, reduceOnly, nowIso } = params;
  const maxLeverageField =
    params.maxLeverage !== undefined ? { maxLeverage: params.maxLeverage } : {};
  const incomingDirection: 'long' | 'short' = side === 'buy' ? 'long' : 'short';
  const existingIndex = state.positions.findIndex((p) => p.coin === coin);
  const existing = existingIndex >= 0 ? state.positions[existingIndex] : undefined;

  if (reduceOnly) {
    if (existing === undefined || existing.side === incomingDirection) {
      return {
        ok: false,
        error: `Reduce-only ${side} order rejected: no opposing ${coin} position to reduce.`,
        reason: 'reduce-only',
      };
    }
  }

  const effectiveSize = reduceOnly && existing !== undefined ? Math.min(size, existing.size) : size;
  const notionalUsd = effectiveSize * fillPx;
  const feeUsd = notionalUsd * feeRate;

  const nextPositions = [...state.positions];
  let cashBalanceUsd = state.cashBalanceUsd;
  let realizedPnlUsd = state.realizedPnlUsd;
  let fillRealizedPnl = 0;
  let chargedFeeUsd = feeUsd;

  if (existing === undefined) {
    const requiredMargin = notionalUsd / leverage;
    if (requiredMargin + feeUsd > cashBalanceUsd) {
      return {
        ok: false,
        error: `Insufficient paper margin (need $${(requiredMargin + feeUsd).toFixed(2)}, available $${cashBalanceUsd.toFixed(2)}).`,
        reason: 'insufficient-margin',
      };
    }
    cashBalanceUsd -= requiredMargin + feeUsd;
    fillRealizedPnl = -feeUsd;
    realizedPnlUsd += fillRealizedPnl;
    nextPositions.push({
      coin,
      side: incomingDirection,
      size: effectiveSize,
      entryPx: fillPx,
      leverage,
      marginUsd: requiredMargin,
      ...maxLeverageField,
    });
  } else if (existing.side === incomingDirection) {
    const addedMargin = notionalUsd / leverage;
    if (addedMargin + feeUsd > cashBalanceUsd) {
      return {
        ok: false,
        error: `Insufficient paper margin (need $${(addedMargin + feeUsd).toFixed(2)}, available $${cashBalanceUsd.toFixed(2)}).`,
        reason: 'insufficient-margin',
      };
    }
    cashBalanceUsd -= addedMargin + feeUsd;
    fillRealizedPnl = -feeUsd;
    realizedPnlUsd += fillRealizedPnl;
    const combinedSize = existing.size + effectiveSize;
    const weightedEntry =
      (existing.entryPx * existing.size + fillPx * effectiveSize) / combinedSize;
    const combinedMargin = existing.marginUsd + addedMargin;
    const combinedLeverage = Number(((combinedSize * weightedEntry) / combinedMargin).toFixed(4));
    nextPositions[existingIndex] = {
      coin,
      side: existing.side,
      size: combinedSize,
      entryPx: weightedEntry,
      leverage: combinedLeverage,
      marginUsd: combinedMargin,
      ...(existing.maxLeverage !== undefined
        ? { maxLeverage: existing.maxLeverage }
        : maxLeverageField),
    };
  } else {
    // Closing, liquidating, or flipping opposing position
    const closedSize = Math.min(existing.size, effectiveSize);
    const closedFraction = closedSize / existing.size;
    const releasedMargin = existing.marginUsd * closedFraction;
    const priceDiff =
      existing.side === 'long' ? fillPx - existing.entryPx : existing.entryPx - fillPx;
    if (kind === 'liquidation') {
      // Isolated liquidation forfeits the position's collateral with no negative cash overflow.
      fillRealizedPnl = -releasedMargin;
      realizedPnlUsd += fillRealizedPnl;
    } else {
      const settledPricePnl = Math.max(-releasedMargin, priceDiff * closedSize);
      const cashBeforeFee = cashBalanceUsd + releasedMargin + settledPricePnl;
      const feeCharged = Math.min(feeUsd, Math.max(0, cashBeforeFee));
      chargedFeeUsd = feeCharged;
      fillRealizedPnl = settledPricePnl - feeCharged;
      realizedPnlUsd += fillRealizedPnl;
      cashBalanceUsd = Math.max(0, cashBeforeFee - feeCharged);
    }

    const remainingExisting = existing.size - closedSize;
    const overflowSize = effectiveSize - closedSize;

    if (remainingExisting > 1e-10) {
      nextPositions[existingIndex] = {
        ...existing,
        size: remainingExisting,
        marginUsd: existing.marginUsd - releasedMargin,
      };
    } else if (overflowSize > 1e-10) {
      const flipMargin = (overflowSize * fillPx) / leverage;
      if (flipMargin > cashBalanceUsd) {
        return {
          ok: false,
          error: `Insufficient paper margin to flip position (need $${flipMargin.toFixed(2)}).`,
          reason: 'insufficient-margin',
        };
      }
      cashBalanceUsd -= flipMargin;
      nextPositions[existingIndex] = {
        coin,
        side: incomingDirection,
        size: overflowSize,
        entryPx: fillPx,
        leverage,
        marginUsd: flipMargin,
        ...maxLeverageField,
      };
    } else {
      nextPositions.splice(existingIndex, 1);
    }
  }

  const fill: PaperFill = {
    id: `paper-fill-${state.nextOid}`,
    coin,
    side,
    kind,
    price: fillPx,
    size: effectiveSize,
    feeUsd: chargedFeeUsd,
    realizedPnlUsd: fillRealizedPnl,
    timestamp: nowIso,
  };

  const nextState: PaperAccountState = {
    ...state,
    cashBalanceUsd: Math.max(0, roundCents(cashBalanceUsd)),
    realizedPnlUsd,
    nextOid: state.nextOid + 1,
    positions: nextPositions,
    fills: [fill, ...state.fills].slice(0, 50),
  };

  return { ok: true, state: nextState, fill };
}

export function placePaperOrder(
  state: PaperAccountState,
  req: PaperOrderRequest,
  markPx: number,
  nowIso: string = new Date().toISOString()
): PaperOrderOutcome {
  if (!Number.isFinite(markPx) || markPx <= 0) {
    return { ok: false, error: 'Live mark price is unavailable for this market.' };
  }
  if (!Number.isFinite(req.size) || req.size <= 0) {
    return { ok: false, error: 'Order size must be a positive number.' };
  }
  const maxLev = req.maxLeverage ?? 50;
  if (!Number.isFinite(req.leverage) || req.leverage < 1 || req.leverage > maxLev) {
    return { ok: false, error: `Leverage must be between 1x and ${maxLev}x.` };
  }

  const reduceOnly = req.reduceOnly === true;

  if (req.orderType === 'market') {
    const filled = executeFill({
      state,
      coin: req.coin,
      side: req.side,
      size: req.size,
      fillPx: markPx,
      leverage: req.leverage,
      maxLeverage: req.maxLeverage,
      kind: 'market',
      feeRate: PAPER_TAKER_FEE_RATE,
      reduceOnly,
      nowIso,
    });
    if (!filled.ok) return filled;
    return { ok: true, status: 'filled', state: filled.state, fill: filled.fill };
  }

  const limitPx = req.limitPx;
  if (limitPx === undefined || !Number.isFinite(limitPx) || limitPx <= 0) {
    return { ok: false, error: 'Limit orders require a valid positive limit price.' };
  }

  const tif = req.tif ?? 'Gtc';

  // Crosses the book immediately? Fill as taker at markPx unless Post-Only (ALO).
  const isMarketable = req.side === 'buy' ? limitPx >= markPx : limitPx <= markPx;
  if (isMarketable) {
    if (tif === 'Alo') {
      return {
        ok: false,
        error: 'Post-only (ALO) limit order rejected because it would cross the mark price.',
      };
    }
    const filled = executeFill({
      state,
      coin: req.coin,
      side: req.side,
      size: req.size,
      fillPx: markPx,
      leverage: req.leverage,
      maxLeverage: req.maxLeverage,
      kind: 'limit',
      feeRate: PAPER_TAKER_FEE_RATE,
      reduceOnly,
      nowIso,
    });
    if (!filled.ok) return filled;
    return { ok: true, status: 'filled', state: filled.state, fill: filled.fill };
  }

  if (tif === 'Ioc') {
    return {
      ok: false,
      error:
        'Immediate-or-Cancel (IOC) limit order did not cross the mark price and was cancelled.',
    };
  }

  // Validate margin + maker fee headroom before resting a non-reduce-only limit order.
  if (!reduceOnly) {
    const notional = req.size * limitPx;
    const requiredHeadroom = notional / req.leverage + notional * PAPER_MAKER_FEE_RATE;
    if (requiredHeadroom > state.cashBalanceUsd) {
      return {
        ok: false,
        error: `Insufficient paper margin for resting order (need $${requiredHeadroom.toFixed(2)}, available $${state.cashBalanceUsd.toFixed(2)}).`,
      };
    }
  }

  const order: PaperOpenOrder = {
    oid: state.nextOid,
    coin: req.coin,
    side: req.side,
    limitPx,
    size: req.size,
    leverage: req.leverage,
    reduceOnly,
    createdAt: nowIso,
    ...(req.maxLeverage !== undefined ? { maxLeverage: req.maxLeverage } : {}),
  };

  return {
    ok: true,
    status: 'resting',
    order,
    state: {
      ...state,
      nextOid: state.nextOid + 1,
      openOrders: [order, ...state.openOrders],
    },
  };
}

export function cancelPaperOrder(state: PaperAccountState, oid: number): PaperAccountState {
  return {
    ...state,
    openOrders: state.openOrders.filter((order) => order.oid !== oid),
  };
}

export function closePaperPosition(
  state: PaperAccountState,
  coin: string,
  markPx: number,
  nowIso: string = new Date().toISOString()
): { ok: true; state: PaperAccountState; fill: PaperFill } | { ok: false; error: string } {
  if (!Number.isFinite(markPx) || markPx <= 0) {
    return { ok: false, error: 'Live mark price is unavailable for this market.' };
  }
  const existing = state.positions.find((p) => p.coin === coin);
  if (existing === undefined) {
    return { ok: false, error: `No open paper position for ${coin}.` };
  }
  return executeFill({
    state,
    coin,
    side: existing.side === 'long' ? 'sell' : 'buy',
    size: existing.size,
    fillPx: markPx,
    leverage: existing.leverage,
    maxLeverage: existing.maxLeverage,
    kind: 'close',
    feeRate: PAPER_TAKER_FEE_RATE,
    reduceOnly: true,
    nowIso,
  });
}

function applyLiquidations(
  state: PaperAccountState,
  markPricesByCoin: ReadonlyMap<string, number>,
  nowIso: string
): PaperAccountState {
  let current = state;
  for (const pos of [...current.positions]) {
    const markPx = markPricesByCoin.get(pos.coin);
    if (markPx === undefined || !Number.isFinite(markPx) || markPx <= 0) continue;
    const liqPx = computePositionLiquidationPx(pos);
    if (liqPx === null) continue;
    const liquidated = pos.side === 'long' ? markPx <= liqPx : markPx >= liqPx;
    if (liquidated) {
      const closed = executeFill({
        state: current,
        coin: pos.coin,
        side: pos.side === 'long' ? 'sell' : 'buy',
        size: pos.size,
        fillPx: markPx,
        leverage: pos.leverage,
        maxLeverage: pos.maxLeverage,
        kind: 'liquidation',
        feeRate: PAPER_TAKER_FEE_RATE,
        reduceOnly: true,
        nowIso,
      });
      if (closed.ok) {
        current = closed.state;
      }
    }
  }
  return current;
}

function recordCancelledOrder(
  state: PaperAccountState,
  order: PaperOpenOrder,
  note: string,
  nowIso: string
): PaperAccountState {
  const fill: PaperFill = {
    id: `paper-fill-${state.nextOid}`,
    coin: order.coin,
    side: order.side,
    kind: 'cancelled',
    price: order.limitPx,
    size: order.size,
    feeUsd: 0,
    realizedPnlUsd: 0,
    timestamp: nowIso,
    note,
  };
  return { ...state, nextOid: state.nextOid + 1, fills: [fill, ...state.fills].slice(0, 50) };
}

/**
 * Advance resting paper orders and check liquidation thresholds against live
 * mark prices. Pure function safe to run on every market poll tick.
 */
export function tickPaperAccount(
  state: PaperAccountState,
  markPricesByCoin: ReadonlyMap<string, number>,
  nowIso: string = new Date().toISOString()
): PaperAccountState {
  // 1. Check liquidations on existing positions first.
  let current = applyLiquidations(state, markPricesByCoin, nowIso);

  // 2. Match resting limit orders whose limit price is crossed by markPx.
  const remainingOrders: PaperOpenOrder[] = [];
  for (const order of current.openOrders) {
    const markPx = markPricesByCoin.get(order.coin);
    if (markPx === undefined || !Number.isFinite(markPx) || markPx <= 0) {
      remainingOrders.push(order);
      continue;
    }
    const triggered = order.side === 'buy' ? markPx <= order.limitPx : markPx >= order.limitPx;
    if (!triggered) {
      remainingOrders.push(order);
      continue;
    }
    const filled = executeFill({
      state: { ...current, openOrders: remainingOrders },
      coin: order.coin,
      side: order.side,
      size: order.size,
      fillPx: order.limitPx,
      leverage: order.leverage,
      maxLeverage: order.maxLeverage,
      kind: 'limit',
      feeRate: PAPER_MAKER_FEE_RATE,
      reduceOnly: order.reduceOnly,
      nowIso,
    });
    if (filled.ok) {
      current = filled.state;
    } else {
      current = recordCancelledOrder(
        current,
        order,
        filled.reason === 'insufficient-margin'
          ? 'cancelled: insufficient margin'
          : 'cancelled: no position left to reduce',
        nowIso
      );
    }
    // Triggered orders that fail margin/reduce-only checks on fill are cancelled explicitly (not re-queued).
  }

  // 3. Re-check liquidations after matching resting orders in case a newly filled position is already past liqPx.
  return applyLiquidations(
    {
      ...current,
      openOrders: remainingOrders,
    },
    markPricesByCoin,
    nowIso
  );
}
