/**
 * Minimal typed subset of the Chrome MV3 extension APIs used by Stackr Wallet
 * so the package compiles cleanly without pulling in heavyweight global types.
 */
export interface ChromeStorageChange {
  oldValue?: unknown;
  newValue?: unknown;
}

export interface ChromeStorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  setAccessLevel?(options: {
    accessLevel: 'TRUSTED_CONTEXTS' | 'TRUSTED_AND_UNTRUSTED_CONTEXTS';
  }): Promise<void>;
}

export interface ChromeMessageSender {
  origin?: string;
  url?: string;
  id?: string;
  /** Set only when the message comes from a content script running in a tab. */
  tab?: { id?: number; url?: string };
}

export interface ChromeWindow {
  id?: number;
}

export interface ChromeApi {
  storage: {
    local: ChromeStorageArea;
    session: ChromeStorageArea;
    onChanged?: {
      addListener(
        listener: (changes: Record<string, ChromeStorageChange>, areaName: string) => void
      ): void;
    };
  };
  alarms: {
    create(name: string, alarmInfo: { delayInMinutes: number }): void;
    clear(name: string): Promise<boolean>;
    onAlarm: {
      addListener(listener: (alarm: { name: string }) => void): void;
    };
  };
  runtime: {
    id: string;
    getURL(path: string): string;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: {
      addListener(
        listener: (
          message: unknown,
          sender: ChromeMessageSender,
          sendResponse: (response?: unknown) => void
        ) => boolean | void
      ): void;
    };
  };
  /** Present in extension contexts; sending to a tab needs no permission. */
  tabs?: {
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
  };
  windows?: {
    create(options: {
      url: string;
      type: 'popup';
      width: number;
      height: number;
      focused?: boolean;
    }): Promise<ChromeWindow | undefined>;
    update(windowId: number, options: { focused: boolean }): Promise<unknown>;
    remove(windowId: number): Promise<void>;
    onRemoved: {
      addListener(listener: (windowId: number) => void): void;
    };
  };
}

function isChromeApi(value: unknown): value is ChromeApi {
  if (typeof value !== 'object' || value === null) return false;
  const runtime: unknown = Reflect.get(value, 'runtime');
  const storage: unknown = Reflect.get(value, 'storage');
  return (
    typeof runtime === 'object' &&
    runtime !== null &&
    typeof Reflect.get(runtime, 'sendMessage') === 'function' &&
    typeof storage === 'object' &&
    storage !== null
  );
}

export function getChromeApi(): ChromeApi {
  const api: unknown = Reflect.get(globalThis, 'chrome');
  if (!isChromeApi(api)) {
    throw new Error('Chrome extension runtime API is not available');
  }
  return api;
}
