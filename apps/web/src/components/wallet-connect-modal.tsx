'use client';

import { useStackrLinkConnection } from '@/lib/stackr-link';
import { useWalletConnections, type WalletId } from '@/lib/use-wallet-connections';
import { walletModalOpenAtom } from '@/lib/wallet-modal-store';
import { useAtom } from 'jotai';
import { useState } from 'react';

import { WalletConnectModalView, type WalletAction } from './wallet-connect-modal-view';

interface WalletConnectModalProps {
  onManualSolanaConnect: () => void;
}

export function WalletConnectModal({ onManualSolanaConnect }: WalletConnectModalProps) {
  const wallets = useWalletConnections(onManualSolanaConnect);
  const stackrLink = useStackrLinkConnection();
  const [open, setOpen] = useAtom(walletModalOpenAtom);
  const [view, setView] = useState<'list' | 'link'>('list');
  const [pending, setPending] = useState<WalletId | null>(null);
  const [error, setError] = useState<{ id: WalletId; action: WalletAction } | null>(null);

  async function run(id: WalletId, action: WalletAction, attempt: () => void | Promise<void>) {
    setPending(id);
    setError(null);
    try {
      await attempt();
    } catch {
      setError({ id, action });
    } finally {
      setPending(null);
    }
  }

  return (
    <WalletConnectModalView
      wallets={wallets}
      stackrLink={stackrLink}
      open={open}
      onOpenChange={setOpen}
      view={view}
      onViewChange={setView}
      pending={pending}
      error={error}
      run={run}
    />
  );
}
