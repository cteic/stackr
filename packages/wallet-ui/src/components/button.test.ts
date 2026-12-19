import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';

vi.mock('tamagui', () => ({ styled: () => 'frame', Text: 'text', View: 'view' }));

describe('wallet Button', () => {
  const handlers = () => ({
    onPress: vi.fn(),
    onPressIn: vi.fn(),
    onPressOut: vi.fn(),
    onLongPress: vi.fn(),
  });

  it('exposes disabled state and suppresses handlers even when passed conflicting ARIA props', () => {
    const { props } = Button({
      ...handlers(),
      children: 'Reject',
      disabled: true,
      'aria-disabled': false,
      accessibilityState: { busy: true },
      tabIndex: 0,
    });
    expect(props.tabIndex).toBe(-1);
    expect(props['aria-disabled']).toBe(true);
    expect(props.accessibilityState).toEqual({ busy: true, disabled: true });
    expect(props.onPress).toBeUndefined();
    expect(props.onPressIn).toBeUndefined();
    expect(props.onPressOut).toBeUndefined();
    expect(props.onLongPress).toBeUndefined();
  });

  it('keeps focus and activation when enabled', () => {
    const events = handlers();
    const { props } = Button({
      ...events,
      children: 'Reject',
      accessibilityState: { busy: false },
    });
    expect(props.tabIndex).toBe(0);
    expect(props['aria-disabled']).toBe(false);
    expect(props.accessibilityState).toEqual({ busy: false });
    expect(props).toMatchObject(events);
  });
});
