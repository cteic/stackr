import { describe, expect, it, vi } from 'vitest';

import { createPrivacyStore } from './privacy-store';

describe('createPrivacyStore', () => {
  it('toggles hideBalances and notifies subscribers', () => {
    const store = createPrivacyStore(false);
    const listener = vi.fn();
    const unsub = store.subscribe(listener);

    expect(store.getState().hideBalances).toBe(false);
    store.toggle();
    expect(store.getState().hideBalances).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    store.setHidden(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsub();
    store.toggle();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getState().hideBalances).toBe(false);
  });
});
