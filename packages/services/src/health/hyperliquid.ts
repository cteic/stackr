import type { HealthPosition, HealthPositionNative } from '@stackr/models';
import { HealthPositionSchema } from '@stackr/models';

import { assertValidAddress } from '../address-guard.js';
import { fetchHyperliquidAccount, type HyperliquidAccountState } from '../hyperliquid.js';
import type { HealthAdapter } from '../ports.js';
import { parseOrThrow } from '../validate.js';

/**
 * Pure normalization from Hyperliquid's clearinghouse state to Stackr's
 * normalized `HealthPosition`. Returns `null` when the account holds no open
 * perpetual positions so empty addresses do not clutter the liquidation card.
 *
 * Liquidation on Hyperliquid occurs when `accountValueUsd` falls to or below
 * `maintenanceMarginUsd`, so `liquidationRisk = maintenanceMarginUsd / accountValueUsd`
 * (0 = safe, >= 1 = liquidatable), directly comparable to Aave's `1 / healthFactor`.
 */
export function normalizeHyperliquidAccount(
  address: string,
  account: HyperliquidAccountState
): HealthPosition | null {
  if (account.positions.length === 0 || account.totalNtlPosUsd <= 0) {
    return null;
  }

  const maintenanceMarginUsd =
    account.crossMaintenanceMarginUsedUsd !== undefined && account.crossMaintenanceMarginUsedUsd > 0
      ? account.crossMaintenanceMarginUsedUsd
      : account.totalMarginUsedUsd * 0.5;

  const accountValueUsd = Math.max(0, account.accountValueUsd);
  const liquidationRisk =
    maintenanceMarginUsd <= 0
      ? 0
      : accountValueUsd <= 0
        ? 1
        : Math.max(0, maintenanceMarginUsd / accountValueUsd);

  const native: HealthPositionNative = {};
  if (maintenanceMarginUsd > 0 && accountValueUsd > 0) {
    native.healthFactor = accountValueUsd / maintenanceMarginUsd;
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
