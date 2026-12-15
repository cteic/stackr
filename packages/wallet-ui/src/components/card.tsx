import { useId, type ReactNode } from 'react';
import { styled, Text, View, type GetProps } from 'tamagui';

/**
 * Card matching `@cteic/ui-tamagui`'s `Card` API (`title`, `headingLevel`,
 * semantic region when titled) styled with Stackr's terminal `Panel` chrome.
 */
const CardFrame = styled(View, {
  name: 'Card',
  backgroundColor: '$card',
  borderWidth: 1,
  borderColor: '$border',
  padding: '$4',
  gap: '$3',
});

const CardTitle = styled(Text, {
  name: 'CardTitle',
  role: 'heading',
  fontFamily: '$mono',
  fontSize: '$3',
  fontWeight: '600',
  letterSpacing: 0.8,
  textTransform: 'uppercase',
  color: '$foreground',
});

export type CardHeadingLevel = 2 | 3 | 4 | 5 | 6;

export interface CardProps extends Omit<GetProps<typeof CardFrame>, 'children'> {
  /** Optional heading — when present, the card is announced as a named region. */
  title?: string | undefined;
  headingLevel?: CardHeadingLevel | undefined;
  children?: ReactNode;
}

export function Card({ title, headingLevel = 2, children, ...rest }: CardProps) {
  const titleId = useId();
  if (title === undefined) {
    return <CardFrame {...rest}>{children}</CardFrame>;
  }
  return (
    <CardFrame role="region" aria-labelledby={titleId} {...rest}>
      <CardTitle id={titleId} aria-level={headingLevel}>
        {title}
      </CardTitle>
      {children}
    </CardFrame>
  );
}
