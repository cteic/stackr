'use client';

import { DEMO_WALLETS } from '@/components/first-run-hero';
import { removeWalletAtom, walletsAtom } from '@/lib/wallet-store';
import { useAtomValue, useSetAtom } from 'jotai';

export function DemoNotice() {
  const wallets = useAtomValue(walletsAtom);
  const remove = useSetAtom(removeWalletAtom);
  const demos = wallets.filter((wallet) =>
    DEMO_WALLETS.some(
      (sample) =>
        sample.chain === wallet.chain &&
        sample.address === wallet.address &&
        sample.label === wallet.label
    )
  );
  if (!demos.length) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-l-2 border-chain-btc bg-muted/50 px-4 py-3 text-xs">
      <p>
        <strong>Demo portfolio</strong> · Public wallets count towards your total.
      </p>
      <button
        type="button"
        className="underline underline-offset-4"
        onClick={() => demos.forEach((wallet) => remove(wallet.id))}
      >
        Remove demo wallets
      </button>
    </div>
  );
}
