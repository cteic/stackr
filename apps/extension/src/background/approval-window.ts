import { z } from 'zod';

import type { ChromeApi } from '../chrome-types.js';

export const APPROVAL_WINDOW_STORAGE_KEY = 'stackr.approvalWindow.v1';

const StoredWindowSchema = z.object({ windowId: z.number().int() });

export interface ApprovalWindowManager {
  /** Focus the open prompt window, or open one. */
  open(): Promise<void>;
  /** Close the prompt window, if open, without counting it as a user close. */
  close(): Promise<void>;
  /** Close a prompt window left over from a stopped worker. */
  closeStale(): Promise<void>;
}

/**
 * One prompt window at a time. A window the user closes while requests wait
 * counts as rejecting them, through `onUserClosed`.
 */
export function createApprovalWindowManager(
  chromeApi: ChromeApi,
  onUserClosed: () => void
): ApprovalWindowManager {
  const windows = chromeApi.windows;
  let windowId: number | null = null;
  const closingIds = new Set<number>();
  let chain: Promise<void> = Promise.resolve();

  async function remember(id: number | null): Promise<void> {
    windowId = id;
    if (id === null) {
      await chromeApi.storage.session.remove(APPROVAL_WINDOW_STORAGE_KEY);
    } else {
      await chromeApi.storage.session.set({ [APPROVAL_WINDOW_STORAGE_KEY]: { windowId: id } });
    }
  }

  windows?.onRemoved.addListener((removedId) => {
    if (closingIds.delete(removedId)) return;
    if (removedId !== windowId) return;
    void remember(null);
    onUserClosed();
  });

  function serial(task: () => Promise<void>): Promise<void> {
    const next = chain.then(task, task);
    chain = next.catch(() => undefined);
    return next;
  }

  return {
    open() {
      return serial(async () => {
        if (windows === undefined) return;
        if (windowId !== null) {
          try {
            await windows.update(windowId, { focused: true });
            return;
          } catch {
            await remember(null);
          }
        }
        const created = await windows.create({
          url: chromeApi.runtime.getURL('popup.html'),
          type: 'popup',
          width: 390,
          height: 620,
          focused: true,
        });
        if (created?.id !== undefined) await remember(created.id);
      });
    },
    close() {
      return serial(async () => {
        if (windows === undefined || windowId === null) return;
        const id = windowId;
        closingIds.add(id);
        await remember(null);
        try {
          await windows.remove(id);
        } catch {
          closingIds.delete(id);
        }
      });
    },
    closeStale() {
      return serial(async () => {
        const stored = await chromeApi.storage.session.get(APPROVAL_WINDOW_STORAGE_KEY);
        const parsed = StoredWindowSchema.safeParse(stored[APPROVAL_WINDOW_STORAGE_KEY]);
        if (!parsed.success || windows === undefined) return;
        await chromeApi.storage.session.remove(APPROVAL_WINDOW_STORAGE_KEY);
        try {
          await windows.remove(parsed.data.windowId);
        } catch {
          // Already closed.
        }
      });
    },
  };
}
