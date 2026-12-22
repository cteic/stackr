'use client';

import type { TourFeedStatus } from '@/lib/tour/tour-model';
import { cn } from '@stackr/ui';
import Link from 'next/link';
import type {
  ButtonHTMLAttributes,
  KeyboardEventHandler,
  MouseEventHandler,
  PointerEventHandler,
  ReactNode,
} from 'react';

const CUT_CLASS =
  'afterlight-cut inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 bg-primary px-6 text-sm font-bold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';

export function CutButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cn(CUT_CLASS, className)} {...props} />;
}

export interface CutLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
  prefetch?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  onKeyDown?: KeyboardEventHandler<HTMLAnchorElement>;
  onPointerDown?: PointerEventHandler<HTMLAnchorElement>;
}

export function CutLink({
  href,
  children,
  className,
  prefetch,
  onClick,
  onKeyDown,
  onPointerDown,
}: CutLinkProps) {
  return (
    <Link
      href={href}
      prefetch={prefetch}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      className={cn(CUT_CLASS, className)}
    >
      {children}
    </Link>
  );
}

export const OUTLINE_CLASS =
  'afterlight-control inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 border border-input bg-card px-5 text-sm font-bold text-foreground transition-colors duration-150 hover:bg-secondary';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedProps<T extends string> {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/** A small group of mutually exclusive toggles. Each is a real pressed button. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: SegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn('inline-flex border border-border bg-background', className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'afterlight-control min-h-11 min-w-14 cursor-pointer border-b-2 px-4 font-mono text-[13px] transition-colors duration-150',
              active
                ? 'border-primary bg-primary/15 text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export interface PanelProps {
  children: ReactNode;
  className?: string;
  accent?: boolean;
  label?: string;
}

export function Panel({ children, className, accent = false, label }: PanelProps) {
  return (
    <section
      aria-label={label}
      className={cn('relative min-w-0 border border-border bg-card p-5 sm:p-6', className)}
    >
      {accent && <span aria-hidden className="absolute -top-px left-0 h-0.5 w-20 bg-primary" />}
      {children}
    </section>
  );
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('font-mono text-[13px] uppercase tracking-wide text-success', className)}>
      {children}
    </p>
  );
}

export interface PageHeadProps {
  eyebrow: string;
  title: string;
  children?: ReactNode;
}

export function PageHead({ eyebrow, title, children }: PageHeadProps) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="afterlight-title mt-1 text-3xl italic text-foreground sm:text-[44px]">
          {title}
        </h1>
      </div>
      {children}
    </div>
  );
}

/** A signed percentage that never relies on colour alone. Nothing when unknown. */
export function Change({ percent }: { percent: number | null }) {
  if (percent === null) return null;
  const up = percent >= 0;
  return (
    <span className={cn('afterlight-amount text-sm', up ? 'text-success' : 'text-destructive')}>
      <span aria-hidden>{up ? '▲ ' : '▼ '}</span>
      {up ? '+' : '−'}
      {Math.abs(percent).toFixed(2)}%
    </span>
  );
}

export function Coin({ asset, size = 40 }: { asset: 'btc' | 'stx'; size?: number }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold text-background',
        asset === 'btc' ? 'bg-chain-btc' : 'bg-chain-stx'
      )}
    >
      {asset === 'btc' ? '₿' : 'S'}
    </span>
  );
}

export interface FeedTagProps {
  status: TourFeedStatus;
  /** What the figures beside the tag are, such as "prices" or "order book". */
  subject: string;
}

/** Says whether the figures beside it are live market data or the built-in sample. */
export function FeedTag({ status, subject }: FeedTagProps) {
  const live = status === 'live';
  return (
    <span
      data-testid="feed-tag"
      data-status={status}
      title={status === 'failed' ? 'The live source did not answer' : undefined}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-current px-2 py-0.5 font-mono text-xs uppercase tracking-wide',
        live ? 'text-success' : 'text-warning'
      )}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
      {live ? `Live ${subject}` : `Sample ${subject}`}
    </span>
  );
}
