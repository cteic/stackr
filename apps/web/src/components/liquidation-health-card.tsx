'use client';

import { ChainCoin } from '@/components/chain-coin';
import { maskFiat } from '@/lib/mask-fiat';
import type { HealthPosition, Protocol } from '@stackr/models';
import { chainMeta } from '@stackr/models';
import type { UseHealthPositionsResult } from '@stackr/queries';
import { formatFiat, type ZestV2Position } from '@stackr/services';
import { Badge, Button, Callout, Card, Skeleton } from '@stackr/ui';
import { AlertTriangle } from 'lucide-react';

import { RiskPill } from './risk-pill';

const protocolLabels: Record<Protocol, string> = {
  'aave-v3': 'Aave v3',
  hyperliquid: 'Hyperliquid',
  kamino: 'Kamino',
  zest: 'Zest V1 (legacy)',
  granite: 'Granite',
  arkadiko: 'Arkadiko',
};

interface HealthValueLabels {
  collateral: string;
  debt: string;
}

/**
 * A perp account has no loan: Hyperliquid's two values are account value and
 * position notional, so they never read as collateral and debt.
 */
export function healthValueLabels(protocol: Protocol): HealthValueLabels {
  if (protocol === 'hyperliquid') {
    return { collateral: 'Account value', debt: 'Position notional' };
  }
  return { collateral: 'Collateral', debt: 'Debt' };
}

function maskAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

interface PricedHealthPositionRowProps {
  position: HealthPosition;
  hideBalance: boolean;
}

function PricedHealthPositionRow({ position, hideBalance }: PricedHealthPositionRowProps) {
  const labels = healthValueLabels(position.protocol);
  const leverage = position.protocol === 'hyperliquid' ? position.native.leverage : undefined;
  return (
    <li className="flex items-center justify-between gap-3 rounded-md border border-border p-3">
      <div className="flex min-w-0 items-center gap-2">
        <ChainCoin
          chain={position.chain}
          size={24}
          label={`${position.chain.toUpperCase()} icon`}
        />
        <div className="min-w-0">
          <Badge variant="default">{protocolLabels[position.protocol]}</Badge>
          <div className="mt-1 text-xs text-muted-foreground">
            {chainMeta[position.chain].name} &middot;{' '}
            <span className="font-mono">{maskAddress(position.address)}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="text-right">
          <div className="text-xs text-muted-foreground">
            {labels.collateral}{' '}
            <span className="font-mono text-foreground">
              {maskFiat(formatFiat(position.collateralValueUsd, 'usd'), hideBalance)}
            </span>
          </div>
          <div className="text-xs text-muted-foreground">
            {labels.debt}{' '}
            <span className="font-mono text-foreground">
              {maskFiat(formatFiat(position.debtValueUsd, 'usd'), hideBalance)}
            </span>
          </div>
          {leverage !== undefined ? (
            <div className="text-xs text-muted-foreground">
              Leverage <span className="font-mono text-foreground">{leverage.toFixed(2)}x</span>
            </div>
          ) : null}
        </div>
        <RiskPill risk={position.liquidationRisk} />
      </div>
    </li>
  );
}

interface ZestV2HealthPositionRowProps {
  position: ZestV2Position;
}

function ZestV2HealthPositionRow({ position }: ZestV2HealthPositionRowProps) {
  return (
    <li className="flex items-start gap-3 rounded-md border border-border p-3">
      <ChainCoin chain="stx" size={24} label="STX icon" />
      <div className="min-w-0">
        <Badge variant="default">Zest V2</Badge>
        <div className="mt-1 text-xs text-muted-foreground">
          Stacks &middot; <span className="font-mono">{maskAddress(position.address)}</span>
        </div>
        <p className="mt-2 text-sm text-foreground">
          {position.debtAssetCount > 0 ? 'Loan detected' : 'Collateral detected'}
        </p>
        <p className="text-xs text-muted-foreground">
          USD values, liquidation risk and alerts aren’t available for Zest V2 in Stackr.
        </p>
        <a
          className="mt-1 inline-block text-xs text-foreground underline"
          href="https://app.zestprotocol.com/market/main"
          target="_blank"
          rel="noreferrer"
        >
          Check position on Zest (opens in a new tab)
        </a>
      </div>
    </li>
  );
}

interface LiquidationHealthCardProps extends UseHealthPositionsResult {
  hideBalance?: boolean;
}

export function LiquidationHealthCard({
  positions,
  zestV2Positions,
  isLoading,
  isFetching,
  isError,
  refresh,
  hideBalance = false,
}: LiquidationHealthCardProps) {
  const hasPositions = positions.length > 0 || zestV2Positions.length > 0;

  return (
    <Card className="mt-4 p-4">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
          Liquidation health
        </h2>
        <Button variant="outline" size="sm" onClick={refresh} disabled={isFetching}>
          {isFetching ? 'Refreshing…' : 'Refresh'}
        </Button>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">Values shown in USD.</p>

      {isError && (
        <Callout variant="error" className="mb-3">
          {!hasPositions
            ? "Couldn't check lending positions: one or more protocol reads failed."
            : 'Some protocol reads failed, so positions below may be incomplete.'}
        </Callout>
      )}

      {isLoading && hasPositions && (
        <p role="status" className="mb-2 text-xs text-muted-foreground">
          Checking other protocols…
        </p>
      )}

      {isLoading && !hasPositions ? (
        <div className="flex flex-col gap-2">
          <Skeleton height="3.5em" />
          <Skeleton height="3.5em" />
        </div>
      ) : !hasPositions ? (
        isError ? null : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No lending positions detected
          </p>
        )
      ) : (
        <ul className="flex flex-col gap-2">
          {positions.map((position) => (
            <PricedHealthPositionRow
              key={`${position.protocol}:${position.address}`}
              position={position}
              hideBalance={hideBalance}
            />
          ))}
          {zestV2Positions.map((position) => (
            <ZestV2HealthPositionRow key={position.address} position={position} />
          ))}
        </ul>
      )}
    </Card>
  );
}
