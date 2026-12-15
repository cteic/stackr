import type { HealthPosition, HealthPositionNative } from '@stackr/models';
import { HealthPositionSchema } from '@stackr/models';

import { assertValidAddress } from '../address-guard.js';
import {
  fetchHyperliquidAccount,
  type HyperliquidAccountState,
  type HyperliquidPosition,
} from '../hyperliquid.js';
import type { HealthAdapter } from '../ports.js';
import { parseOrThrow } from '../validate.js';

/** Maintenance margin is half the initial margin at the asset's leverage cap. */
function maintenanceRate(position: HyperliquidPosition): number {
  return 1 / (2 * (position.maxLeverage ?? position.leverageValue));
}

function marginRisk(maintenanceUsd: number, equityUsd: number): number {
  if (maintenanceUsd <= 0) return 0;
  return equityUsd <= 0 ? 1 : maintenanceUsd / equityUsd;
}

/**
 * Cross positions share one pool of equity, which excludes any margin set aside
 * for isolated positions.
 */
function crossRisk(account: HyperliquidAccountState): number {
  const cross = account.positions.filter(({ leverageType }) => leverageType === 'cross');
  if (cross.length === 0) return 0;
  const maintenanceUsd =
    account.crossMaintenanceMarginUsedUsd ??
    cross.reduce((sum, position) => sum + position.positionValueUsd * maintenanceRate(position), 0);
  return marginRisk(maintenanceUsd, account.crossAccountValueUsd ?? account.accountValueUsd);
}

/**
 * An isolated position is liquidated on its own margin, however healthy the rest
 * of the account is. Its equity follows from the liquidation price: what is left
 * at that price is the maintenance margin, plus the distance still to fall.
 */
function isolatedRisk(position: HyperliquidPosition): number {
  if (position.liquidationPx === null || position.size <= 0) return 0;
  const rate = maintenanceRate(position);
  const markPx = position.positionValueUsd / position.size;
  const equityUsd =
    position.size * (Math.abs(markPx - position.liquidationPx) + rate * position.liquidationPx);
  return marginRisk(position.positionValueUsd * rate, equityUsd);
}

/**
 * Pure normalization from Hyperliquid's clearinghouse state to Stackr's
 * normalized `HealthPosition`. Returns `null` when the account holds no open
 * perpetual positions so empty addresses do not clutter the liquidation card.
 *
 * `liquidationRisk` is the worst margin pool in the account: the shared cross
 * pool or any single isolated position (0 = safe, >= 1 = liquidatable).
 */
export function normalizeHyperliquidAccount(
  address: string,
  account: HyperliquidAccountState
): HealthPosition | null {
  if (account.positions.length === 0 || account.totalNtlPosUsd <= 0) {
    return null;
  }

  const accountValueUsd = Math.max(0, account.accountValueUsd);
  const liquidationRisk = Math.max(
    crossRisk(account),
    ...account.positions
      .filter(({ leverageType }) => leverageType === 'isolated')
      .map((position) => isolatedRisk(position))
  );

  const native: HealthPositionNative = {};
  if (liquidationRisk > 0) {
    native.healthFactor = 1 / liquidationRisk;
  }
  if (accountValueUsd > 0) {
    native.ltv = account.totalMarginUsedUsd / accountValueUsd;
  }

  return parseOrThrow(
    HealthPositionSchema,
    {
      chain: 'eth',
      protocol: 'hyperliquid',
      address,
      collateralValueUsd: accountValueUsd,
      debtValueUsd: Math.max(0, account.totalNtlPosUsd),
      liquidationRisk,
      native,
      oracle: 'hyperliquid-oracle',
      updatedAt: new Date().toISOString(),
    },
    'hyperliquid.fetchPosition(egress)'
  );
}

/**
 * Read and normalize one EVM account's Hyperliquid perpetual liquidation risk.
 */
export async function fetchHyperliquidPosition(
  address: string,
  read: (address: string) => Promise<HyperliquidAccountState> = fetchHyperliquidAccount
): Promise<HealthPosition | null> {
  assertValidAddress('eth', address);
  return normalizeHyperliquidAccount(address, await read(address));
}

/** Hyperliquid perps implementation of the `HealthAdapter` port. */
export const hyperliquidHealthAdapter: HealthAdapter = {
  protocol: 'hyperliquid',
  chain: 'eth',
  fetchPosition: (address: string) => fetchHyperliquidPosition(address),
};
