import { buyUrlForChain } from '@stackr/features/ramp';
import type { Chain } from '@stackr/models';

import { styles } from './styles.js';

/**
 * "Buy with card" beside a receive address. The popup holds no checkout of its
 * own: this opens stackr.ie/buy in a new tab with the chain's native coin and
 * this address filled in. Renders nothing on a chain with nothing to buy.
 */
export interface BuyLinkProps {
  chain: Chain;
  address: string;
}

export function BuyLink({ chain, address }: BuyLinkProps) {
  const url = buyUrlForChain(chain, address);
  if (url === undefined) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        style={{ ...styles.secondaryBtn, textAlign: 'center', textDecoration: 'none' }}
      >
        Buy with card
      </a>
      <div style={styles.muted}>
        Opens stackr.ie and sends it this address. The checkout is run by Swapped.
      </div>
    </div>
  );
}
