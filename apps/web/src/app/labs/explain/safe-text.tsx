import { addressPieces } from '@/lib/explain/address-pieces';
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
  const pieces = addressPieces(address, differing);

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
