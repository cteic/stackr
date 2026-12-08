import { describeMsat, type InvoiceResult, type InvoiceSummary } from '@cteic/btc-hrt';
import { textSafety } from '../safety/text-safety.js';
import {
  formatDuration,
  formatTimestamp,
  hiddenWarning,
  networkBadge,
  plural,
} from './view-format.js';
import type { FactView, IdentifierView, InvoiceView, ViewBase } from './view-types.js';

function descriptionFact(invoice: InvoiceSummary): FactView {
  if (invoice.description === undefined) {
    return { label: 'Description', value: 'Hashed', detail: 'Only its SHA-256 is in the invoice' };
  }
  const safe = textSafety.inspect(invoice.description);
  return {
    label: 'Description',
    value: safe.plain === '' ? '(empty)' : safe.plain,
    detail: 'Written by the payee. Not checked by anyone.',
    safe,
  };
}

/** The view for a decoded invoice: amount, description as safe text, expiry and routing. */
export function invoiceView(result: InvoiceResult, base: ViewBase): InvoiceView {
  const { invoice } = result;
  const description = descriptionFact(invoice);
  const routes =
    invoice.route_hints === 0 ? 'No private routes' : plural(invoice.route_hints, 'private route');
  const blinded =
    invoice.blinded_paths > 0 ? `, ${plural(invoice.blinded_paths, 'blinded path')}` : '';
  const identifiers: IdentifierView[] = [
    { label: 'Payment hash', value: invoice.payment_hash },
    { label: 'Payee node', value: invoice.payee },
  ];
  if (invoice.description_hash !== undefined) {
    identifiers.push({ label: 'Description hash', value: invoice.description_hash });
  }
  if (invoice.fallback_address !== undefined) {
    identifiers.push({ label: 'On-chain fallback', value: invoice.fallback_address });
  }
  return {
    ...base,
    kind: 'invoice',
    heading: 'Lightning invoice',
    warnings: [
      ...base.warnings,
      ...(description.safe
        ? hiddenWarning('description', 'The description', description.safe)
        : []),
    ],
    badges: [
      networkBadge(invoice.network),
      invoice.expired
        ? { label: 'Expired', tone: 'error' }
        : { label: 'Not expired', tone: 'success' },
    ],
    amount: invoice.amount_msat === undefined ? undefined : describeMsat(invoice.amount_msat),
    facts: [
      description,
      {
        label: 'Expires',
        value: formatTimestamp(invoice.expires_at),
        detail: `${formatDuration(invoice.expiry_seconds)} after creation at ${formatTimestamp(invoice.created_at)}`,
      },
      {
        label: 'Routing',
        value: `${routes}${blinded}`,
        detail: `Final hop time lock at least ${plural(invoice.min_final_cltv_delta, 'block')}`,
      },
    ],
    identifiers,
    features: invoice.features.map(
      feature =>
        `${feature.name} (bit ${String(feature.bit)}, ${feature.required ? 'required' : 'optional'})`,
    ),
  };
}
