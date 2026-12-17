import { styled, View, type GetProps } from 'tamagui';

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
  name: 'Button',
  role: 'button',
  tabIndex: 0,
  flexDirection: 'row',
  flexWrap: 'nowrap',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  backgroundColor: '$background',
  borderWidth: 1,
  borderColor: 'transparent',

  variants: {
    size: {
      md: { height: '$4', paddingHorizontal: '$4', borderRadius: '$3', gap: '$4' },
      sm: { height: '$3', paddingHorizontal: '$3', borderRadius: '$3', gap: '$3' },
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

export function Button({
  disabled = false,
  tabIndex = 0,
  accessibilityState,
  onPress,
  onPressIn,
  onPressOut,
  onLongPress,
  ...props
}: GetProps<typeof ButtonFrame>) {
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
