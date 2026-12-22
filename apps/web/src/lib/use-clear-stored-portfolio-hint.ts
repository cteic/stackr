import { useEffect, useState } from 'react';

import { STORED_PORTFOLIO_ATTRIBUTE } from './stored-portfolio-hint';

/**
 * Removes the hint once the caller has rendered with what storage holds.
 *
 * The stored lists are read in the effects of the first commit, and each read
 * asks for a re-render. The state set here is asked for in that same round of
 * effects, so it lands in the same render as the stored values. The hint is
 * removed after that render is on the page, never before it.
 */
export function useClearStoredPortfolioHint(): void {
  const [storageRendered, setStorageRendered] = useState(false);

  useEffect(() => {
    setStorageRendered(true);
  }, []);

  useEffect(() => {
    if (storageRendered) document.documentElement.removeAttribute(STORED_PORTFOLIO_ATTRIBUTE);
  }, [storageRendered]);
}
