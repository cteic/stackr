'use client';

import { Collectibles } from '@/components/collectibles';
import { Header } from '@/components/header';
import { buildCollectibleAddresses, hasCollectibleAddresses } from '@/lib/collectible-addresses';
import { isDemoWallet } from '@/lib/demo-portfolio';
import { hideBalanceAtom } from '@/lib/settings-store';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import { useAtomValue } from 'jotai';
import Link from 'next/link';

export default function CollectiblesPage() {
  const wallets = useAtomValue(walletsAtom);
  const connectedAddresses = useAtomValue(connectedAddressesAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);

  const addressesByChain = buildCollectibleAddresses(
    wallets.filter((wallet) => !isDemoWallet(wallet)),
    connectedAddresses
  );
  const hasAddresses = hasCollectibleAddresses(addressesByChain);

  return (
    <>
      <Header />
      <main className="page-shell flex flex-1 flex-col">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Collectibles</h1>
        </div>

        {hasAddresses ? (
          <Collectibles addressesByChain={addressesByChain} hideBalance={hideBalance} />
        ) : (
          <div className="flex min-h-[50vh] flex-1 flex-col items-center justify-center">
            <div className="w-full rounded-lg border border-dashed px-6 py-12 text-center text-muted-foreground">
              <p className="mb-2 text-base">No collectibles to show</p>
              <p className="text-sm">
                Add or connect a Stacks or Bitcoin wallet to see its collectibles here.{' '}
                <Link
                  href="/wallet/add"
                  className="rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  Add a wallet
                </Link>
              </p>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
