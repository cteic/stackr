import type { DifferingRange, SafeText } from '@stackr/features/safety';
import { cn } from '@stackr/ui';

export interface SafeTextViewProps {
  safe: SafeText;
  className?: string;
}

export function SafeTextView({ safe, className }: SafeTextViewProps) {
  return (
    <bdi className={cn('whitespace-pre-wrap break-words', className)}>
      {safe.parts.map((part, index) =>
        part.kind === 'text' ? (
          <span key={index}>{part.text}</span>
        ) : (
          <abbr
            key={index}
            title={part.name}
            aria-label={`hidden character ${part.codePoint}, ${part.name}`}
            data-hidden-character={part.codePoint}
            className="mx-px rounded-sm border border-warning px-0.5 font-mono text-[0.75em] text-warning no-underline"
          >
            [{part.codePoint}]
          </abbr>
        )
      )}
      {safe.truncated ? <span aria-label="text cut short">…</span> : null}
    </bdi>
  );
}

export interface AddressDiffProps {
  address: string;
  differing: readonly DifferingRange[];
  className?: string;
}

export function AddressDiff({ address, differing, className }: AddressDiffProps) {
  const pieces: { text: string; differs: boolean }[] = [];
  let at = 0;
  for (const range of differing) {
    if (range.start > at) pieces.push({ text: address.slice(at, range.start), differs: false });
    pieces.push({ text: address.slice(range.start, range.end), differs: true });
    at = range.end;
  }
  if (at < address.length) pieces.push({ text: address.slice(at), differs: false });

  return (
    <span className={cn('break-all font-mono', className)}>
      {pieces.map((piece, index) =>
        piece.differs ? (
          <mark
            key={index}
            className="bg-destructive/25 text-foreground underline decoration-dotted"
          >
            {piece.text}
          </mark>
        ) : (
          <span key={index}>{piece.text}</span>
        )
      )}
    </span>
  );
}
