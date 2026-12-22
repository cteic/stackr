/**
 * A first-paint hint for returning visitors.
 *
 * The server cannot see what a browser has saved, so it renders `/` as a
 * first visit. A visitor who already tracks something would then see the
 * first-visit landing until the app hydrates. The inline script below runs
 * before first paint and marks the root when a wallet or holding is stored,
 * and globals.css keeps the landing hidden while the mark is there. The
 * dashboard removes the mark once it has mounted, so it never outlives the
 * first paint.
 */
export const STORED_PORTFOLIO_ATTRIBUTE = 'data-stored-portfolio';

/**
 * Marks the root when the browser holds a saved wallet or holding. It is
 * serialised into the page with `toString`, so it must stand alone: plain
 * syntax, no imports and nothing read from this module's scope.
 */
export function markStoredPortfolio(): void {
  try {
    let stored = 0;
    const lists = [
      ['stackr-wallets', 'wallets'],
      ['stackr-holdings', 'holdings'],
    ];
    for (let index = 0; index < lists.length; index += 1) {
      try {
        const entry = lists[index];
        const raw = entry ? localStorage.getItem(String(entry[0])) : null;
        const state = raw ? JSON.parse(raw).state : null;
        const list = state && entry ? state[String(entry[1])] : null;
        if (Array.isArray(list)) stored += list.length;
      } catch {
        // One damaged entry must not hide what the other one holds.
      }
    }
    if (stored > 0) document.documentElement.setAttribute('data-stored-portfolio', '');
  } catch {
    // Unreadable storage is a first visit as far as the first paint goes.
  }
}

export const STORED_PORTFOLIO_SCRIPT = `(${markStoredPortfolio.toString()})()`;
