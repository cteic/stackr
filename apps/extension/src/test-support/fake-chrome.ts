import type {
  ChromeApi,
  ChromeMessageSender,
  ChromeStorageArea,
  ChromeStorageChange,
} from '../chrome-types.js';

type ChangeListener = (changes: Record<string, ChromeStorageChange>, areaName: string) => void;

export interface FakeStorageArea extends ChromeStorageArea {
  readonly data: Map<string, unknown>;
  /** The level last set, or null while Chrome's default applies. */
  readonly access: { level: string | null; failWith: Error | null };
}

function createArea(areaName: string, listeners: Set<ChangeListener>): FakeStorageArea {
  const data = new Map<string, unknown>();
  const access: FakeStorageArea['access'] = { level: null, failWith: null };
  function clone(value: unknown): unknown {
    return value === undefined ? undefined : structuredClone(value);
  }
  return {
    data,
    access,
    async get(keys) {
      const out: Record<string, unknown> = {};
      for (const key of typeof keys === 'string' ? [keys] : keys) {
        if (data.has(key)) out[key] = clone(data.get(key));
      }
      return out;
    },
    async set(items) {
      const changes: Record<string, ChromeStorageChange> = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: clone(data.get(key)), newValue: clone(value) };
        data.set(key, clone(value));
      }
      for (const listener of listeners) listener(changes, areaName);
    },
    async remove(keys) {
      const changes: Record<string, ChromeStorageChange> = {};
      for (const key of typeof keys === 'string' ? [keys] : keys) {
        if (!data.has(key)) continue;
        changes[key] = { oldValue: clone(data.get(key)) };
        data.delete(key);
      }
      for (const listener of listeners) listener(changes, areaName);
    },
    async setAccessLevel({ accessLevel }) {
      if (access.failWith !== null) throw access.failWith;
      access.level = accessLevel;
    },
  };
}

export interface FakeBrowser {
  local: FakeStorageArea;
  session: FakeStorageArea;
  /** Alarms that are set, by name, with their delay. */
  alarms: Map<string, number>;
  openWindows: Set<number>;
  createdWindows: number[];
  /** Messages the worker sent to tabs, in order. */
  tabMessages: { tabId: number; message: unknown }[];
  /** Tabs with no content script listening: sending to them fails. */
  closedTabs: Set<number>;
  /** A fresh `ChromeApi` over the same storage, as a restarted worker would see it. */
  api(): FakeChromeApi;
}

export interface FakeChromeApi extends ChromeApi {
  fireAlarm(name: string): void;
  /** The user closes a window. */
  closeWindow(windowId: number): void;
}

export const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
export const EXTENSION_BASE = `chrome-extension://${EXTENSION_ID}/`;

/** Sender for the extension's own popup page. */
export const POPUP_SENDER: ChromeMessageSender = {
  id: EXTENSION_ID,
  url: `${EXTENSION_BASE}popup.html`,
  origin: `chrome-extension://${EXTENSION_ID}`,
};

/** Sender for our content script on a web page: same id, page url. */
export function contentScriptSender(pageOrigin: string, tabId = 7): ChromeMessageSender {
  return {
    id: EXTENSION_ID,
    url: `${pageOrigin}/`,
    origin: pageOrigin,
    tab: { id: tabId },
  };
}

/**
 * In-memory browser: storage, alarms and windows. `api()` gives a new
 * `ChromeApi` over the same browser, so a test can stop one worker and start
 * another without losing storage.
 */
export function createFakeBrowser(): FakeBrowser {
  const changeListeners = new Set<ChangeListener>();
  const local = createArea('local', changeListeners);
  const session = createArea('session', changeListeners);
  const alarms = new Map<string, number>();
  const openWindows = new Set<number>();
  const createdWindows: number[] = [];
  const tabMessages: { tabId: number; message: unknown }[] = [];
  const closedTabs = new Set<number>();
  let nextWindowId = 100;
  // Only the newest worker's listeners are live, as in a real restart.
  let alarmListeners: ((alarm: { name: string }) => void)[] = [];
  let windowListeners: ((windowId: number) => void)[] = [];

  function api(): FakeChromeApi {
    alarmListeners = [];
    windowListeners = [];
    return {
      storage: {
        local,
        session,
        onChanged: {
          addListener(listener) {
            changeListeners.add(listener);
          },
        },
      },
      alarms: {
        create(name, info) {
          alarms.set(name, info.delayInMinutes);
        },
        async clear(name) {
          return alarms.delete(name);
        },
        onAlarm: {
          addListener(listener) {
            alarmListeners.push(listener);
          },
        },
      },
      runtime: {
        id: EXTENSION_ID,
        getURL: (path) => `${EXTENSION_BASE}${path}`,
        async sendMessage() {
          throw new Error('sendMessage is not used by the background');
        },
        onMessage: {
          addListener() {
            // The test calls the handler directly.
          },
        },
      },
      tabs: {
        async sendMessage(tabId, message) {
          if (closedTabs.has(tabId)) throw new Error('Receiving end does not exist.');
          tabMessages.push({ tabId, message: structuredClone(message) });
          return undefined;
        },
      },
      windows: {
        async create() {
          nextWindowId += 1;
          openWindows.add(nextWindowId);
          createdWindows.push(nextWindowId);
          return { id: nextWindowId };
        },
        async update(windowId) {
          if (!openWindows.has(windowId)) throw new Error('No window');
          return {};
        },
        async remove(windowId) {
          if (!openWindows.delete(windowId)) throw new Error('No window');
          for (const listener of windowListeners) listener(windowId);
        },
        onRemoved: {
          addListener(listener) {
            windowListeners.push(listener);
          },
        },
      },
      fireAlarm(name) {
        alarms.delete(name);
        for (const listener of alarmListeners) listener({ name });
      },
      closeWindow(windowId) {
        if (!openWindows.delete(windowId)) return;
        for (const listener of windowListeners) listener(windowId);
      },
    };
  }

  return { local, session, alarms, openWindows, createdWindows, tabMessages, closedTabs, api };
}
