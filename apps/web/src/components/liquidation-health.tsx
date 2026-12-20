'use client';

import { getDemoHealthPositions, isDemoAddress } from '@/lib/demo-portfolio';
import { useHealthPositions, type HealthAddressesByChain } from '@stackr/queries';

import { LiquidationHealthCard } from './liquidation-health-card';

interface LiquidationHealthProps {
  addressesByChain: HealthAddressesByChain;
  hideBalance?: boolean;
}

export function LiquidationHealth({ addressesByChain, hideBalance }: LiquidationHealthProps) {
  const liveAddresses: HealthAddressesByChain = {
    eth: (addressesByChain.eth ?? []).filter((addr) => !isDemoAddress('eth', addr)),
    sol: (addressesByChain.sol ?? []).filter((addr) => !isDemoAddress('sol', addr)),
    stx: (addressesByChain.stx ?? []).filter((addr) => !isDemoAddress('stx', addr)),
  };

  const demoPositions = getDemoHealthPositions(addressesByChain);
  const liveHealth = useHealthPositions(liveAddresses);

  return (
    <LiquidationHealthCard
      {...liveHealth}
      positions={[...demoPositions, ...liveHealth.positions]}
      hideBalance={hideBalance}
    />
  );
}
