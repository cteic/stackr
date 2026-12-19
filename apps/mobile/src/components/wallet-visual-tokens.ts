/**
 * The backup and signature views share this small set of visual token names.
 * These are references to the app theme, not a separate palette or scale.
 */
export const walletVisualTokens = {
  colour: {
    accent: '$accent',
    accentText: '$accentText',
    background: '$background',
    border: '$border',
    negative: '$negative',
    surface: '$surface',
    text: '$text',
    textFaint: '$textFaint',
    textMuted: '$textMuted',
    warning: '$warning',
  },
  space: {
    1: '$1',
    2: '$2',
    3: '$3',
    4: '$4',
    5: '$5',
  },
  radius: {
    2: '$2',
    3: '$3',
    5: '$5',
  },
  typeSize: {
    2: '$2',
    3: '$3',
    4: '$4',
    5: '$5',
  },
  family: {
    mono: '$mono',
  },
} as const;
