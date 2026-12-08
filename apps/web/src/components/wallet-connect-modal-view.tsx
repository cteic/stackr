'use client';

import { ChainCoin } from '@/components/chain-coin';
import { StackrLinkPane } from '@/components/stackr-link-pane';
import type { StackrLinkConnection } from '@/lib/stackr-link';
import type { WalletConnection, WalletId } from '@/lib/use-wallet-connections';
import { chainMeta, ChainSchema, type Chain } from '@stackr/models';
import { Button, Dialog, DialogContent, DialogDescription, DialogTitle } from '@stackr/ui';
import Link from 'next/link';

export type WalletAction = 'connect' | 'disconnect';

// Overlapping icons beyond this crowd the row and push the wallet name onto
// a second line in the dialog's narrow width — most visibly for the Stackr
// Wallet entry, which lists every supported chain until it's paired.
const MAX_VISIBLE_CHAIN_ICONS = 2;

interface ChainIconStackProps {
  chains: readonly Chain[];
}

function ChainIconStack({ chains }: ChainIconStackProps) {
  const visible = chains.slice(0, MAX_VISIBLE_CHAIN_ICONS);
  const overflow = chains.length - visible.length;

  return (
    <div className="flex shrink-0 items-center -space-x-2">
      {visible.map((chain) => (
        <ChainCoin key={chain} chain={chain} size={24} label={`${chain.toUpperCase()} icon`} />
      ))}
      {overflow > 0 && (
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-border bg-muted text-[10px] font-semibold text-muted-foreground">
          +{overflow}
        </span>
      )}
    </div>
  );
}

interface StackrLinkRowProps {
  stackrLink: StackrLinkConnection;
  busy: boolean;
  onPair: () => void;
}

function StackrLinkRow({ stackrLink, busy, onPair }: StackrLinkRowProps) {
  return (
    <li className="rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <ChainIconStack chains={stackrLink.connected ? stackrLink.chains : ChainSchema.options} />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-foreground">Stackr Wallet</div>
            <div className="text-xs text-muted-foreground">
              {stackrLink.connected
                ? stackrLink.chains.map((c) => chainMeta[c].symbol).join(' · ')
                : 'Pair the mobile signer by QR'}
            </div>
          </div>
        </div>

        {stackrLink.connected ? (
          <Button size="sm" variant="ghost" className="shrink-0" onClick={stackrLink.disconnect}>
            Disconnect
          </Button>
        ) : stackrLink.available ? (
          <Button size="sm" className="shrink-0" onClick={onPair} disabled={busy}>
            Pair
          </Button>
        ) : (
          <Button size="sm" variant="outline" className="shrink-0" disabled>
            Unavailable
          </Button>
        )}
      </div>
      {!stackrLink.available && !stackrLink.connected && (
        <p className="mt-2 text-xs text-muted-foreground">
          Pairing needs the sync service configured for this deployment.
        </p>
      )}
    </li>
  );
}

interface BrowserWalletRowProps {
  wallet: WalletConnection;
  busy: boolean;
  connecting: boolean;
  error?: WalletAction;
  onWatchOnly: () => void;
  run: (id: WalletId, action: WalletAction, attempt: () => void | Promise<void>) => void;
}

function BrowserWalletRow({
  wallet,
  busy,
  connecting,
  error,
  onWatchOnly,
  run,
}: BrowserWalletRowProps) {
  return (
    <li className="rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <ChainIconStack chains={wallet.chains} />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-foreground">{wallet.name}</div>
            <div className="text-xs text-muted-foreground">
              {wallet.chains.map((c) => chainMeta[c].symbol).join(' · ')}
            </div>
          </div>
        </div>

        {wallet.connected ? (
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0"
            onClick={() => run(wallet.id, 'disconnect', wallet.disconnect)}
            disabled={busy}
          >
            Disconnect
          </Button>
        ) : wallet.installed ? (
          <Button
            size="sm"
            className="shrink-0"
            onClick={() => run(wallet.id, 'connect', wallet.connect)}
            disabled={busy}
          >
            {connecting ? 'Connecting…' : 'Connect'}
          </Button>
        ) : (
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <a href={wallet.installUrl} target="_blank" rel="noopener noreferrer">
              Install
            </a>
          </Button>
        )}
      </div>

      {error ? (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error === 'connect' ? (
            <>
              Connection failed or was cancelled. Try again or{' '}
              <Link className="underline" href="/wallet/add" onClick={onWatchOnly}>
                add a watch-only address
              </Link>
              .
            </>
          ) : (
            'Could not disconnect. Try again.'
          )}
        </p>
      ) : (
        !wallet.installed &&
        !wallet.connected && (
          <p className="mt-2 text-xs text-muted-foreground">Not detected in this browser.</p>
        )
      )}
    </li>
  );
}

interface WalletConnectModalViewProps {
  wallets: WalletConnection[];
  stackrLink: StackrLinkConnection;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: 'list' | 'link';
  onViewChange: (view: 'list' | 'link') => void;
  pending: WalletId | null;
  error: { id: WalletId; action: WalletAction } | null;
  run: BrowserWalletRowProps['run'];
}

export function WalletConnectModalView({
  wallets,
  stackrLink,
  open,
  onOpenChange,
  view,
  onViewChange,
  pending,
  error,
  run,
}: WalletConnectModalViewProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogTitle>Connect a wallet</DialogTitle>
        <DialogDescription>
          Read-only. Stackr never asks to sign or move funds. Wallets are used only to read your
          addresses.
        </DialogDescription>
        {view === 'link' ? (
          <StackrLinkPane
            onAddresses={stackrLink.applyAnnouncedAddresses}
            onBack={() => onViewChange('list')}
          />
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            <StackrLinkRow
              stackrLink={stackrLink}
              busy={pending !== null}
              onPair={() => onViewChange('link')}
            />
            {wallets.map((wallet) => (
              <BrowserWalletRow
                key={wallet.id}
                wallet={wallet}
                busy={pending !== null}
                connecting={pending === wallet.id}
                error={error?.id === wallet.id ? error.action : undefined}
                onWatchOnly={() => onOpenChange(false)}
                run={run}
              />
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
