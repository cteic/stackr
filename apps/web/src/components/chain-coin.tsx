import { chainCoinSrc } from '@/lib/chain-coin';
import type { Chain } from '@stackr/models';
import Image from 'next/image';

export interface ChainCoinProps {
  chain: Chain;
  /** Rendered width and height in pixels. */
  size?: number;
  /** Accessible name. Omit when a visible label already names the chain. */
  label?: string;
}

/**
 * A chain's coin logo that bobs gently and spins on hover. The motion lives in
 * globals.css (`.chain-coin`) and stops under prefers-reduced-motion.
 */
export function ChainCoin({ chain, size = 28, label }: ChainCoinProps) {
  return (
    <span
      className="chain-coin"
      data-chain={chain}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {/* Local SVGs gain nothing from the image optimiser, so skip it. */}
      <Image
        className="chain-coin-face"
        src={chainCoinSrc(chain)}
        alt=""
        width={size}
        height={size}
        unoptimized
      />
    </span>
  );
}
