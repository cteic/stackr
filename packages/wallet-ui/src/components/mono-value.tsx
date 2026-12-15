import { styled, Text, type GetProps } from 'tamagui';

import { truncateMiddle } from '../format';

const MonoText = styled(Text, {
  name: 'MonoValue',
  fontFamily: '$mono',
  fontSize: '$2',
  color: '$mutedForeground',
});

const DEFAULT_HEAD = 6;
const DEFAULT_TAIL = 4;

export interface MonoValueProps extends Omit<GetProps<typeof MonoText>, 'children'> {
  /** The full value, such as an address, transaction hash, or ID. */
  value: string;
  /** Characters kept at the start. */
  head?: number | undefined;
  /** Characters kept at the end. */
  tail?: number | undefined;
}

/**
 * A long value shortened in the middle while keeping the full value accessible
 * to screen readers (matches `@cteic/ui-tamagui`'s `MonoValue`).
 */
export function MonoValue({
  value,
  head = DEFAULT_HEAD,
  tail = DEFAULT_TAIL,
  ...rest
}: MonoValueProps) {
  const shortened = truncateMiddle(value, { head, tail });
  if (shortened === value) {
    return <MonoText {...rest}>{value}</MonoText>;
  }
  return (
    <MonoText aria-label={value} {...rest}>
      {shortened}
    </MonoText>
  );
}
