import { useEffect, useRef, useState } from 'react';
import { styled, Text, View } from 'tamagui';

import {
  buildCopyAccessibleName,
  runCopyAction,
  type CopyStatus,
  type CopyText,
} from '../copy-action';
import { Button, type ButtonProps } from './button';

const CopyFrame = styled(View, {
  name: 'CopyButton',
  flexDirection: 'row',
  alignItems: 'center',
  gap: '$2',
});

const CopyStatusLabel = styled(Text, {
  name: 'CopyStatus',
  fontFamily: '$mono',
  fontSize: '$1',
  color: '$mutedForeground',
});

const DEFAULT_RESET_MS = 2000;

export type { CopyStatus, CopyText };
export { buildCopyAccessibleName, runCopyAction };

export interface CopyButtonProps extends Omit<ButtonProps, 'children' | 'onPress'> {
  /** The text written to the clipboard. */
  value: string;
  /** Visible button text; stays stable while status text announces the outcome. */
  label?: string | undefined;
  /** Context appended to the accessible name (e.g. `"Bitcoin address"`). */
  context?: string | undefined;
  copiedMessage?: string | undefined;
  failedMessage?: string | undefined;
  /** Milliseconds before the status message clears. */
  resetAfterMs?: number | undefined;
  /** Platform clipboard writer (e.g. `Clipboard.setStringAsync`). */
  copy: CopyText;
}

/**
 * Clipboard action matching `@cteic/ui-tamagui`'s `CopyButton` contract:
 * keeps the button label stable, shows a transient status confirmation, and
 * cancels its reset timer cleanly on unmount.
 */
export function CopyButton({
  value,
  label = 'Copy',
  context,
  copiedMessage = 'Copied',
  failedMessage = 'Could not copy',
  resetAfterMs = DEFAULT_RESET_MS,
  copy,
  ...rest
}: CopyButtonProps) {
  const [status, setStatus] = useState<CopyStatus>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      if (resetTimer.current !== undefined) clearTimeout(resetTimer.current);
    };
  }, []);

  async function handleCopy() {
    if (resetTimer.current !== undefined) clearTimeout(resetTimer.current);
    const next = await runCopyAction(copy, value);
    if (!isMounted.current) return;
    setStatus(next);
    resetTimer.current = setTimeout(() => {
      if (isMounted.current) setStatus('idle');
    }, resetAfterMs);
  }

  const message = status === 'copied' ? copiedMessage : status === 'failed' ? failedMessage : '';

  return (
    <CopyFrame>
      <Button
        variant="secondary"
        size="sm"
        aria-label={buildCopyAccessibleName(label, context)}
        onPress={() => {
          void handleCopy();
        }}
        {...rest}
      >
        {label}
      </Button>
      {message === '' ? null : (
        <CopyStatusLabel role="status" aria-live="polite">
          {message}
        </CopyStatusLabel>
      )}
    </CopyFrame>
  );
}
