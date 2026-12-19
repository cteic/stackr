import { describe, expect, it, vi } from 'vitest';

import { Button, Input } from './controls';

interface StyledCall {
  base: unknown;
  config: unknown;
  result: unknown;
}

const { styledCalls } = vi.hoisted(() => {
  const calls: StyledCall[] = [];
  return { styledCalls: calls };
});

vi.mock('@tamagui/input', () => ({ Input: 'input' }));
vi.mock('tamagui', () => ({
  style: (value: object) => value,
  styled: (base: unknown, config: unknown) => {
    const result = `styled-${styledCalls.length}`;
    styledCalls.push({ base, config, result });
    return result;
  },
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

describe('mobile Input', () => {
  it('styles the Tamagui input with the app tokens the stock Tamagui 2 Input used', () => {
    const call = styledCalls.find((entry) => entry.result === Input);

    expect(call?.base).toBe('input');
    expect(call?.config).toEqual({
      displayName: 'Input',
      fontFamily: 'body',
      height: '4',
      paddingHorizontal: '3',
      borderRadius: '3',
      borderWidth: 1,
      color: 'color',
      backgroundColor: 'background',
    });
  });
});
