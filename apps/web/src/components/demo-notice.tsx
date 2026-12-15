'use client';

import { hasDemoWalletsAtom, removeDemoWalletsAtom } from '@/lib/wallet-store';
import { useAtomValue, useSetAtom } from 'jotai';

export function DemoNotice() {
  const hasDemos = useAtomValue(hasDemoWalletsAtom);
  const remove = useSetAtom(removeDemoWalletsAtom);
  if (!hasDemos) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-l-2 border-chain-btc bg-muted/50 px-4 py-3 text-xs">
      <p>
        <strong>Demo portfolio</strong> · Public wallets count towards your total.
      </p>
      <button type="button" className="underline underline-offset-4" onClick={() => remove()}>
        Remove demo wallets
      </button>
    </div>
  );
}
