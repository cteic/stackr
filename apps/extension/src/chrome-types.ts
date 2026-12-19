/**
 * Minimal typed subset of the Chrome MV3 extension APIs used by Stackr Wallet
 * so the package compiles cleanly without pulling in heavyweight global types.
 */
export interface ChromeStorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export interface ChromeMessageSender {
  origin?: string;
  url?: string;
  id?: string;
}

export interface ChromeApi {
  storage: {
    local: ChromeStorageArea;
    session: ChromeStorageArea;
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
    sendMessage<T = unknown>(message: unknown): Promise<T>;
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
  windows?: {
    create(options: {
      url: string;
      type: 'popup';
      width: number;
      height: number;
    }): Promise<unknown>;
  };
}

export function getChromeApi(): ChromeApi {
  const api = (globalThis as { chrome?: ChromeApi }).chrome;
  if (api === undefined) {
    throw new Error('Chrome extension runtime API is not available');
  }
  return api;
}
