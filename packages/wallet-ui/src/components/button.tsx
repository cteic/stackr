import { styled, Text, View, type GetProps } from 'tamagui';

/**
 * Button matching `@cteic/ui-tamagui`'s public API (`variant`, `size`, `disabled`,
 * string `children` so screen readers get consistent text on every platform,
 * 44px/32px WCAG touch targets, and dashed border when disabled).
 */
const ButtonFrame = styled(View, {
  name: 'Button',
  role: 'button',
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
  borderWidth: 1,
  borderColor: 'transparent',
  cursor: 'pointer',
  opacity: { default: 1, press: 0.85 },

  variants: {
    variant: {
      primary: {
        backgroundColor: 'primary',
        borderColor: 'primary',
      },
      secondary: {
        backgroundColor: 'secondary',
        borderColor: 'border',
      },
      ghost: {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
      },
      danger: {
        backgroundColor: 'background',
        borderColor: 'destructive',
      },
    },
    size: {
      sm: { minHeight: 'controlSm', paddingHorizontal: '3', paddingVertical: '1' },
      md: { minHeight: 'controlMd', paddingHorizontal: '4', paddingVertical: '2' },
    },
    disabled: {
      true: {
        backgroundColor: 'muted',
        borderColor: 'border',
        borderStyle: 'dashed',
        opacity: 0.7,
        pointerEvents: 'none',
      },
    },
  } as const,

  defaultVariants: {
    variant: 'primary',
    size: 'md',
  },
});

const ButtonLabel = styled(Text, {
  name: 'ButtonLabel',
  fontFamily: 'mono',
  fontWeight: '600',
  letterSpacing: 0.5,
  textTransform: 'uppercase',

  variants: {
    variant: {
      primary: { color: 'primaryForeground' },
      secondary: { color: 'secondaryForeground' },
      ghost: { color: 'mutedForeground' },
      danger: { color: 'destructive' },
    },
    size: {
      sm: { fontSize: '2' },
      md: { fontSize: '3' },
    },
    disabled: {
      true: { color: 'mutedForeground' },
    },
  } as const,

  defaultVariants: {
    variant: 'primary',
    size: 'md',
  },
});

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

type ButtonFrameProps = GetProps<typeof ButtonFrame>;

export interface ButtonProps extends Omit<
  ButtonFrameProps,
  'variant' | 'size' | 'disabled' | 'children'
> {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  disabled?: boolean | undefined;
  /** String label so the same text reaches assistive tech on every platform. */
  children: string;
}

export function Button({
  variant = 'primary',
  size = 'md',
  disabled = false,
  children,
  tabIndex = 0,
  accessibilityState,
  onPress,
  onPressIn,
  onPressOut,
  onLongPress,
  ...rest
}: ButtonProps) {
  return (
    <ButtonFrame
      {...rest}
      variant={variant}
      size={size}
      disabled={disabled}
      aria-disabled={disabled}
      accessibilityState={disabled ? { ...accessibilityState, disabled: true } : accessibilityState}
      tabIndex={disabled ? -1 : tabIndex}
      onPress={disabled ? undefined : onPress}
      onPressIn={disabled ? undefined : onPressIn}
      onPressOut={disabled ? undefined : onPressOut}
      onLongPress={disabled ? undefined : onLongPress}
    >
      <ButtonLabel variant={variant} size={size} disabled={disabled}>
        {children}
      </ButtonLabel>
    </ButtonFrame>
  );
}
