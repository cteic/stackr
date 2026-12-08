/** Formatting shared by the invoice and transaction views. No locale and no clock. */
import { formatInteger, type LockStatus } from '@cteic/btc-hrt';
import type { SafeText } from '../safety/text-safety.js';
import type { BadgeView, WarningView } from './view-types.js';

export function plural(count: number, noun: string): string {
  return `${formatInteger(BigInt(count))} ${noun}${count === 1 ? '' : 's'}`;
}

/** "2017-06-01T10:57:38Z" becomes "2017-06-01 10:57:38 UTC". No locale, no clock. */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

const DURATION_UNITS: readonly (readonly [number, string])[] = [
  [86_400 * 7, 'week'],
  [86_400, 'day'],
  [3600, 'hour'],
  [60, 'minute'],
];

/** Picks the largest unit that divides the seconds exactly: 3600 is "1 hour". */
export function formatDuration(seconds: number): string {
  const [size, name] = DURATION_UNITS.find(([unit]) => seconds > 0 && seconds % unit === 0) ?? [
    1,
    'second',
  ];
  return plural(seconds / size, name);
}

export function networkBadge(network: string): BadgeView {
  return { label: network, tone: network === 'mainnet' ? 'warning' : 'info' };
}

/** A lock that is off, absent or passed delays nothing, so it gets no badge. */
export function locktimeBadge(status: LockStatus): BadgeView | undefined {
  if (status === 'pending') return { label: 'Time-locked', tone: 'warning' };
  if (status === 'height') return { label: 'Height lock', tone: 'info' };
  return undefined;
}

export function hiddenWarning(id: string, where: string, safe: SafeText): WarningView[] {
  const warnings: WarningView[] = [];
  if (safe.hiddenCount > 0) {
    const direction = safe.hasBidiControl
      ? ' Some of them can reverse the order of the text around them.'
      : '';
    warnings.push({
      id,
      title: `${where} contains ${plural(safe.hiddenCount, 'hidden character')}`,
      body: `They are shown as labelled markers in brackets.${direction} Do not trust what the text appears to say.`,
    });
  }
  const { hasLookAlikeWord, hasMixedScript, hasUrl } = safe.findings;
  if (hasLookAlikeWord || hasMixedScript) {
    warnings.push({
      id: `${id}-letters`,
      title: `${where} uses letters that imitate ordinary ones`,
      body: 'Some words are written in styled letters or another alphabet that looks Latin. They may not say what they appear to.',
    });
  }
  if (hasUrl) {
    warnings.push({
      id: `${id}-link`,
      title: `${where} contains a link`,
      body: 'Anyone can write a link into this text. Stackr does not open it, and you should not either unless you trust the sender.',
    });
  }
  return warnings;
}
