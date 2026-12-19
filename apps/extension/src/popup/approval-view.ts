const WARNING_PREFIX = 'WARNING:';

export interface ApprovalPayloadView {
  /** Lines the signer flagged, without the prefix, to show above Approve. */
  warnings: string[];
  /** The rest of the description, in order. */
  body: string;
}

/**
 * Pull the signer's `WARNING:` lines (unknown Solana programs, token
 * authority changes, a PSBT that may move any asset) out of the description
 * so the prompt can show them in their own style.
 */
export function splitApprovalWarnings(payloadDisplay: string): ApprovalPayloadView {
  const warnings: string[] = [];
  const bodyLines: string[] = [];
  for (const line of payloadDisplay.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith(WARNING_PREFIX)) {
      warnings.push(trimmed.slice(WARNING_PREFIX.length).trim());
    } else {
      bodyLines.push(line);
    }
  }
  return { warnings, body: bodyLines.join('\n') };
}
