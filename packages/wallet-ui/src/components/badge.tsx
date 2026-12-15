import { styled, Text, type GetProps } from 'tamagui';

/**
 * Status pill matching `@cteic/ui-tamagui`'s `Badge` API (`tone`, string `children`).
 */
const BadgeFrame = styled(Text, {
  name: 'Badge',
  alignSelf: 'flex-start',
  fontFamily: '$mono',
  fontSize: '$1',
  fontWeight: '600',
  letterSpacing: 0.8,
  textTransform: 'uppercase',
  paddingHorizontal: '$2',
  paddingVertical: '$1',
  borderWidth: 1,
  overflow: 'hidden',

  variants: {
    tone: {
      neutral: {
        backgroundColor: '$secondary',
        borderColor: '$border',
        color: '$mutedForeground',
      },
      success: {
        backgroundColor: '$muted',
        borderColor: '$success',
        color: '$success',
      },
      warning: {
        backgroundColor: '$muted',
        borderColor: '$warning',
        color: '$warning',
      },
      danger: {
        backgroundColor: '$muted',
        borderColor: '$destructive',
        color: '$destructive',
      },
      info: {
        backgroundColor: '$secondary',
        borderColor: '$ring',
        color: '$foreground',
      },
    },
  } as const,

  defaultVariants: {
    tone: 'neutral',
  },
});

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export interface BadgeProps extends Omit<GetProps<typeof BadgeFrame>, 'tone' | 'children'> {
  tone?: BadgeTone | undefined;
  /** The status in words — colour supports it, never replaces it. */
  children: string;
}

export function Badge({ tone = 'neutral', ...rest }: BadgeProps) {
  return <BadgeFrame tone={tone} {...rest} />;
}
