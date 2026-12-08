'use client';

import { useHealthPositions, type HealthAddressesByChain } from '@stackr/queries';

import { LiquidationHealthCard } from './liquidation-health-card';

interface LiquidationHealthProps {
  addressesByChain: HealthAddressesByChain;
  hideBalance?: boolean;
}

export function LiquidationHealth({ addressesByChain, hideBalance }: LiquidationHealthProps) {
  const health = useHealthPositions(addressesByChain);
  return <LiquidationHealthCard {...health} hideBalance={hideBalance} />;
}
