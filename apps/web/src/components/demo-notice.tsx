'use client';

import { hasDemoHoldingsAtom, removeDemoHoldingsAtom } from '@/lib/holdings-store';
import { hasDemoWalletsAtom, removeDemoWalletsAtom } from '@/lib/wallet-store';
import { useAtomValue, useSetAtom } from 'jotai';

/**
 * Shown on the dashboard whenever synthetic demo wallets or holdings are active.
 * Lets a visitor clear only the synthetic demo entries in one click without
 * disturbing any personal addresses or holdings they added alongside them.
 */
export interface DemoNoticeProps {
  /** True when real wallets or holdings exist, so the total leaves the demo entries out. */
  excludedFromTotal?: boolean;
}

export function DemoNotice({ excludedFromTotal = false }: DemoNoticeProps) {
  const hasWallets = useAtomValue(hasDemoWalletsAtom);
  const hasHoldings = useAtomValue(hasDemoHoldingsAtom);
  const removeWallets = useSetAtom(removeDemoWalletsAtom);
  const removeHoldings = useSetAtom(removeDemoHoldingsAtom);
  if (!hasWallets && !hasHoldings) return null;

  function removeDemo() {
    removeWallets();
    removeHoldings();
  }

  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-border border-l-2 border-l-chain-btc bg-muted/50 px-4 py-3 text-xs"
    >
      <p className="text-muted-foreground">
        <strong className="text-foreground">Synthetic demo portfolio</strong> · Sample balances,
        lending health and activity run locally with no live keys.
        {excludedFromTotal && ' Demo wallets and holdings are not included in your total.'}
      </p>
      <button
        type="button"
        className="cursor-pointer font-medium text-primary underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        onClick={removeDemo}
      >
        Remove demo portfolio
      </button>
    </div>
  );
}
