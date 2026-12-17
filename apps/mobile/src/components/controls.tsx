import { Input as InputBase } from '@tamagui/input';
import { style, styled, View, type GetProps } from 'tamagui';

/**
 * The app's own Button, matching the stock Tamagui Button under this app's
 * config. Tamagui 3 replaces the stock skin with one that sizes controls on a
 * new ladder and fades them on press and when disabled, so the app keeps its
 * own copy to look and behave the same across the upgrade.
 *
 * `md` is the stock default `$true` size and `sm` the stock `$3` size: the
 * height, horizontal padding, radius and gap read the same tokens those sizes
 * read.
 */
const ButtonFrame = styled(View, {
  displayName: 'Button',
  role: 'button',
  tabIndex: 0,
  flexDirection: 'row',
  flexWrap: 'nowrap',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  backgroundColor: 'background',
  borderWidth: 1,
  borderColor: 'transparent',

  variants: {
    size: {
      md: { height: '4', paddingHorizontal: '4', borderRadius: '3', gap: '4' },
      sm: { height: '3', paddingHorizontal: '3', borderRadius: '3', gap: '3' },
    },
    chromeless: {
      true: {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        shadowColor: 'transparent',
      },
    },
    disabled: {
      true: { pointerEvents: 'none' },
    },
  } as const,

  defaultVariants: {
    size: 'md',
  },
});

/**
 * The app's own Input, matching the stock Tamagui 2 Input under this config:
 * 16px high with 12px horizontal padding and an 8px radius, in the body
 * family with no font size of its own.
 */
export const Input = styled(InputBase, {
  displayName: 'Input',
  fontFamily: 'body',
  height: '4',
  paddingHorizontal: '3',
  borderRadius: '3',
  borderWidth: 1,
  color: 'color',
  backgroundColor: 'background',
});

/**
 * Content padding for the scrolling wallet screens. Tamagui 3 types a
 * ScrollView's `contentContainerStyle` as a piece built by `style()`.
 */
export const screenContentStyle = style({ padding: 20, paddingTop: 72, gap: 20 });

type ButtonProps = Omit<GetProps<typeof ButtonFrame>, 'disabled'> & { disabled?: boolean };

export function Button({
  disabled = false,
  tabIndex = 0,
  accessibilityState,
  onPress,
  onPressIn,
  onPressOut,
  onLongPress,
  ...props
}: ButtonProps) {
  return (
    <ButtonFrame
      {...props}
      disabled={disabled}
      tabIndex={disabled ? -1 : tabIndex}
      aria-disabled={disabled || undefined}
      accessibilityState={disabled ? { ...accessibilityState, disabled: true } : accessibilityState}
      onPress={disabled ? undefined : onPress}
      onPressIn={disabled ? undefined : onPressIn}
      onPressOut={disabled ? undefined : onPressOut}
      onLongPress={disabled ? undefined : onLongPress}
    />
  );
}
