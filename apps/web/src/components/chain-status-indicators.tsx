'use client';

import { connectedAddressesAtom } from '@/lib/wallet-store';
import { chainMeta, type Chain } from '@stackr/models';
import { Tooltip, TooltipContent, TooltipTrigger } from '@stackr/ui';
import { useAtomValue } from 'jotai';

const CHAINS: Chain[] = ['eth', 'sol', 'stx', 'btc', 'sui'];

/**
 * A row of per-chain coins in the header. Each coin bobs gently and spins on
 * hover. A chain is "lit" (full opacity) when an address is connected for it,
 * dimmed otherwise. Connected state is read from the wallet store, which the
 * wallet sync layer keeps current.
 */
export function ChainStatusIndicators() {
  const connectedAddresses = useAtomValue(connectedAddressesAtom);

  return (
    <div className="chain-coins flex items-center gap-1.5" aria-label="Connected chains">
      {CHAINS.map((chain) => {
        const connected = (connectedAddresses[chain]?.length ?? 0) > 0;
        return (
          <Tooltip key={chain}>
            <TooltipTrigger asChild>
              <span className={connected ? 'opacity-100' : 'opacity-70'}>
                <span
                  className="chain-coin"
                  data-chain={chain}
                  role="img"
                  aria-label={`${chain.toUpperCase()} icon`}
                >
                  <img
                    className="chain-coin-face"
                    src={`/tokens/${chain}.svg`}
                    alt=""
                    width={28}
                    height={28}
                  />
                </span>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {chainMeta[chain].name}: {connected ? 'connected' : 'not connected'}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
