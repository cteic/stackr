'use client';

import { isDemoHolding, isDemoWallet } from '@/lib/demo-portfolio';
import { holdingsAtom, removeHoldingAtom } from '@/lib/holdings-store';
import { removeWalletAtom, walletsAtom } from '@/lib/wallet-store';
import { useAtomValue, useSetAtom } from 'jotai';

/**
 * Shown on the dashboard whenever synthetic demo wallets or holdings are active.
 * Lets a visitor clear only the synthetic demo entries in one click without
 * disturbing any personal addresses or holdings they added alongside them.
 */
export function DemoNotice() {
  const wallets = useAtomValue(walletsAtom);
  const holdings = useAtomValue(holdingsAtom);
  const removeWallet = useSetAtom(removeWalletAtom);
  const removeHolding = useSetAtom(removeHoldingAtom);

  const demoWallets = wallets.filter(isDemoWallet);
  const demoHoldings = holdings.filter(isDemoHolding);

  if (demoWallets.length === 0 && demoHoldings.length === 0) return null;

  function removeDemo() {
    demoWallets.forEach((wallet) => removeWallet(wallet.id));
    demoHoldings.forEach((holding) => removeHolding(holding.id));
  }

  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-border border-l-2 border-l-chain-btc bg-muted/50 px-4 py-3 text-xs"
    >
      <p className="text-muted-foreground">
        <strong className="text-foreground">Synthetic demo portfolio</strong> · Sample balances,
        lending health and activity run locally with no live keys.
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
