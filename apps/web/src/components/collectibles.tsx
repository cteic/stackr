'use client';

import { getDemoCollectibles } from '@/lib/demo-collectibles';
import { createNftCardView, type NftCardView } from '@stackr/features';
import type { NftProtocol, Wallet } from '@stackr/models';
import { useNftHoldings, type NftAddressesByChain } from '@stackr/queries';
import {
  Button,
  Callout,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Skeleton,
} from '@stackr/ui';

import { NftMedia } from './nft-media';

interface CollectiblesProps {
  /**
   * Watched + connected addresses to read collectibles for, grouped by chain.
   * Ships Stacks SIP-9 and Bitcoin Ordinals; EVM / Solana plug in here as
   * their adapters land (#93).
   */
  addressesByChain: NftAddressesByChain;
  /** Wallets whose demo collectibles are shown first, marked as demo. Never fetched. */
  demoWallets?: readonly Pick<Wallet, 'chain' | 'address'>[];
  hideBalance?: boolean;
}

const PROTOCOL_LABELS: Record<NftProtocol, string> = {
  sip9: 'Stacks NFTs',
  ordinal: 'Bitcoin Ordinals',
};

function protocolList(protocols: NftProtocol[]): string {
  return protocols.map((protocol) => PROTOCOL_LABELS[protocol]).join(' and ');
}

export function Collectibles({
  addressesByChain,
  demoWallets = [],
  hideBalance = false,
}: CollectiblesProps) {
  const demoAssets = getDemoCollectibles(demoWallets);
  const { assets, isLoading, isFetching, isError, failedProtocols, unavailableProtocols, refresh } =
    useNftHoldings(addressesByChain);
  const demoKeys = new Set(
    demoAssets.map((asset) => createNftCardView(asset, { hideBalance }).key)
  );
  const cards = [...demoAssets, ...assets].map((asset) =>
    createNftCardView(asset, { hideBalance })
  );
  const hasLiveAddresses = Object.values(addressesByChain).some(
    (addresses) => addresses !== undefined && addresses.length > 0
  );
  const failedLabel = protocolList(failedProtocols);

  return (
    <Card className="mt-4 p-4">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">Collectibles</h2>
        {hasLiveAddresses && (
          <Button variant="outline" size="sm" onClick={refresh} disabled={isFetching}>
            {isFetching ? 'Refreshing…' : 'Refresh'}
          </Button>
        )}
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        Floor values are estimates and aren&apos;t included in your portfolio total.
      </p>

      {demoAssets.length > 0 && (
        <p className="mb-3 text-xs text-muted-foreground">
          Demo collectibles are samples. They are not on chain.
        </p>
      )}

      {isError && (
        <Callout variant="error" className="mb-3">
          {cards.length === 0
            ? `Couldn't load ${failedLabel}: the read failed.`
            : `Couldn't load ${failedLabel}. Collectibles below may be incomplete.`}
        </Callout>
      )}

      {unavailableProtocols.length > 0 && (
        <p className="mb-3 text-xs text-muted-foreground">
          {protocolList(unavailableProtocols)} are not shown: no indexer is configured.
        </p>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          <Skeleton height="11em" />
          <Skeleton height="11em" />
          <Skeleton height="11em" />
          <Skeleton height="11em" />
        </div>
      ) : cards.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {isError ? 'No collectibles confirmed.' : 'No collectibles found'}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {cards.map((card) => (
            <li key={card.key}>
              <div className="relative overflow-hidden rounded-lg border border-border">
                <CollectibleViewer card={card} />
                {demoKeys.has(card.key) && (
                  <span className="pointer-events-none absolute left-2 top-2 rounded-sm bg-background/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground">
                    Demo
                  </span>
                )}
                <div className="p-2">
                  <div className="truncate text-xs font-medium text-foreground" title={card.name}>
                    {card.name}
                  </div>
                  {card.collectionName && (
                    <div
                      className="truncate text-xs text-muted-foreground"
                      title={card.collectionName}
                    >
                      {card.collectionName}
                    </div>
                  )}
                  {card.floorText && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {card.floorLabel}{' '}
                      <span className="font-mono text-foreground">{card.floorText}</span>
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface CollectibleViewerProps {
  card: NftCardView;
}

/** The card's thumbnail, which opens the full-size media with its controls. */
function CollectibleViewer({ card }: CollectibleViewerProps) {
  return (
    <Dialog>
      <DialogTrigger
        aria-label={`View ${card.name}`}
        className="block aspect-square w-full overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <NftMedia media={card.media} mode="thumbnail" alt="" />
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-8">{card.name}</DialogTitle>
        <DialogDescription className="mt-1">
          {card.collectionName ?? 'No collection'}
        </DialogDescription>
        <div className="mt-4 aspect-square overflow-hidden rounded-lg bg-muted">
          <NftMedia
            media={card.media}
            mode="full"
            alt={card.name}
            className="h-full w-full object-contain"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
