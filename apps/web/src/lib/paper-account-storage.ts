import {
  createInitialPaperAccount,
  parsePaperAccountState,
  type PaperAccountState,
} from '@stackr/features';

export interface StoredPaperAccount {
  state: PaperAccountState;
  /** True when something was stored but could not be read, so the account was reset. */
  wasReset: boolean;
}

function normaliseJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return raw;
  }
}

/**
 * Read a stored paper account and say whether it had to be reset. The parser
 * falls back to a fresh account on any bad field; this tells that apart from
 * a stored account that really is fresh.
 */
export function readStoredPaperAccount(raw: string | null): StoredPaperAccount {
  const state = parsePaperAccountState(raw);
  if (raw === null || raw.trim() === '') return { state, wasReset: false };
  const fresh = JSON.stringify(createInitialPaperAccount());
  const wasReset = JSON.stringify(state) === fresh && normaliseJson(raw) !== fresh;
  return { state, wasReset };
}
