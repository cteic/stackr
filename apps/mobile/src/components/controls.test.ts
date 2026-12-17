import { describe, expect, it, vi } from 'vitest';

import { Button } from './controls';

vi.mock('@tamagui/input', () => ({ Input: 'input' }));
vi.mock('tamagui', () => ({
  style: (value: object) => value,
  styled: () => 'button-frame',
  View: 'view',
}));

describe('mobile Button', () => {
  const handlers = () => ({
    onPress: vi.fn(),
    onPressIn: vi.fn(),
    onPressOut: vi.fn(),
    onLongPress: vi.fn(),
  });

  it('disables activation and exposes disabled state to assistive technology', () => {
    const { props } = Button({ ...handlers(), disabled: true, accessibilityState: { busy: true } });

    expect(props.tabIndex).toBe(-1);
    expect(props['aria-disabled']).toBe(true);
    expect(props.accessibilityState).toEqual({ busy: true, disabled: true });
    expect(props.onPress).toBeUndefined();
    expect(props.onPressIn).toBeUndefined();
    expect(props.onPressOut).toBeUndefined();
    expect(props.onLongPress).toBeUndefined();
  });

  it('passes through normal activation and accessibility state when enabled', () => {
    const events = handlers();
    const { props } = Button({ ...events, accessibilityState: { busy: false } });

    expect(props.tabIndex).toBe(0);
    expect(props['aria-disabled']).toBeUndefined();
    expect(props.accessibilityState).toEqual({ busy: false });
    expect(props).toMatchObject(events);
  });
});
