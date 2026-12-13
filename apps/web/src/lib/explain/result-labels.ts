import type { ExplainView, FactView } from '@stackr/features/explain';

export function copyLabel(name: string): string {
  return `Copy ${name}`;
}

export function countedTitle(title: string, count: number): string {
  return `${title} (${count})`;
}

export function amountLabel(kind: ExplainView['kind']): string {
  return kind === 'invoice' ? 'Amount' : 'Total out';
}

export function showsPlainValue(fact: FactView): boolean {
  return fact.safe === undefined || (fact.safe.parts.length === 0 && !fact.safe.truncated);
}
