import type { ChromeStorageArea } from '../chrome-types.js';

export const TAB_REGISTRY_STORAGE_KEY = 'stackr.siteTabs.v1';
/** Enough for any real use; stops one site growing the list without limit. */
export const MAX_TABS_PER_ORIGIN = 50;

type SiteTabs = Record<string, number[]>;

function parseSiteTabs(raw: unknown): SiteTabs {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: SiteTabs = {};
  for (const [origin, ids] of Object.entries(raw)) {
    if (!Array.isArray(ids)) continue;
    const tabIds = ids.filter((id): id is number => Number.isInteger(id));
    if (tabIds.length > 0) out[origin] = tabIds.slice(-MAX_TABS_PER_ORIGIN);
  }
  return out;
}

export interface TabRegistry {
  /** A tab showing `origin` sent a request. */
  remember(origin: string, tabId: number): Promise<void>;
  tabsFor(origin: string): Promise<number[]>;
  forget(origin: string, tabId: number): Promise<void>;
}

/**
 * The tabs each site has used the wallet from, so the worker can tell only
 * those tabs about that site. Kept in session storage, which content scripts
 * cannot read, so it survives the worker stopping.
 */
export function createTabRegistry(session: ChromeStorageArea): TabRegistry {
  let loaded: Promise<SiteTabs> | null = null;
  let chain: Promise<void> = Promise.resolve();

  function current(): Promise<SiteTabs> {
    loaded ??= session
      .get(TAB_REGISTRY_STORAGE_KEY)
      .then((stored) => parseSiteTabs(stored[TAB_REGISTRY_STORAGE_KEY]))
      .catch(() => ({}));
    return loaded;
  }

  function update(change: (tabs: SiteTabs) => SiteTabs | null): Promise<void> {
    const next = chain.then(async () => {
      const before = await current();
      const after = change(before);
      if (after === null) return;
      loaded = Promise.resolve(after);
      await session.set({ [TAB_REGISTRY_STORAGE_KEY]: after });
    });
    chain = next.catch(() => undefined);
    return next;
  }

  return {
    remember(origin, tabId) {
      return update((tabs) => {
        const ids = tabs[origin] ?? [];
        if (ids.includes(tabId)) return null;
        return { ...tabs, [origin]: [...ids, tabId].slice(-MAX_TABS_PER_ORIGIN) };
      });
    },
    async tabsFor(origin) {
      await chain;
      return [...((await current())[origin] ?? [])];
    },
    forget(origin, tabId) {
      return update((tabs) => {
        const ids = tabs[origin];
        if (ids === undefined || !ids.includes(tabId)) return null;
        const rest = ids.filter((id) => id !== tabId);
        const { [origin]: _dropped, ...others } = tabs;
        return rest.length > 0 ? { ...others, [origin]: rest } : others;
      });
    },
  };
}
