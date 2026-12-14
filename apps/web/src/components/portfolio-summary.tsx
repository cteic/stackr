'use client';

import { maskFiat } from '@/lib/mask-fiat';
import { Sparkline } from '@stackr/charts/react';
import type { Currency } from '@stackr/models';
import { formatChange, formatFiat } from '@stackr/services';
import { Badge, Card, Skeleton } from '@stackr/ui';

interface PortfolioSummaryProps {
  totalFiat: number;
  currency: Currency;
  change24h?: number;
  sparklineData?: number[];
  isLoading: boolean;
  isError?: boolean;
  hideBalance?: boolean;
}

export function PortfolioSummary({
  totalFiat,
  currency,
  change24h,
  sparklineData,
  isLoading,
  isError = false,
  hideBalance = false,
}: PortfolioSummaryProps) {
  return (
    <Card className="mb-4 border-t-2 border-t-primary bg-linear-to-br from-card to-accent/40 p-4 sm:p-6">
      <h2 className="text-sm text-muted-foreground mb-2">Total Portfolio Value</h2>
      <div className="flex flex-wrap items-center gap-4">
        <div>
          {isLoading ? (
            <Skeleton width={180} height="2.5rem" />
          ) : isError ? (
            <div className="text-3xl font-mono font-bold text-muted-foreground">&mdash;</div>
          ) : (
            <div className="break-all text-2xl sm:text-4xl font-mono font-bold tracking-tight tabular-nums text-foreground">
              {maskFiat(formatFiat(totalFiat, currency), hideBalance)}
            </div>
          )}
          {!isLoading && !isError && change24h !== undefined && (
            <Badge variant={change24h >= 0 ? 'success' : 'error'} className="mt-1">
              {formatChange(change24h)} · 24h
            </Badge>
          )}
          {!isLoading && isError && (
            <div className="mt-1 text-xs text-muted-foreground">Couldn&apos;t load prices</div>
          )}
        </div>
        {!isError && sparklineData && sparklineData.length >= 2 && (
          <div className="ml-auto" title="Asset price · 7 days">
            <Sparkline data={sparklineData} width={120} height={40} />
          </div>
        )}
      </div>
    </Card>
  );
}
