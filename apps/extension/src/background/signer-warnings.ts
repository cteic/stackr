const WARNING_PREFIX = 'WARNING: ';

/** Warnings `describeStxTransaction` writes. */
const STX_WARNINGS: ReadonlySet<string> = new Set([
  'this transaction may move any asset in your account',
]);

/** What `describeSolTransaction` says after `instruction <n> `. */
const SOL_INSTRUCTION_WARNINGS: ReadonlySet<string> = new Set([
  'lets a delegate move your tokens',
  'changes who may move your tokens',
  'changes the authority of a token account or mint',
  'destroys tokens',
  'closes a token account',
  'is a token instruction this wallet does not recognise',
  'hands control of an account to another program',
  'is a System Program instruction this wallet does not recognise',
  'calls a program this wallet cannot read',
]);

const SOL_INSTRUCTION_WARNING = /^instruction (\d+) (.+)$/;

function isSignerWarning(text: string): boolean {
  if (STX_WARNINGS.has(text)) return true;
  const match = SOL_INSTRUCTION_WARNING.exec(text);
  return match !== null && match[2] !== undefined && SOL_INSTRUCTION_WARNINGS.has(match[2]);
}

export interface SignerDescription {
  /** The description without the warning lines. */
  payloadDisplay: string;
  /** Wallet-written warnings, without the prefix. */
  warnings: string[];
}

/**
 * Split a signer description into its text and its warnings. A description
 * can quote site-chosen text, such as a memo with a line break in it, so a
 * line counts as a warning only when it is one the signer itself writes.
 * Any other `WARNING:` line stays in the text, where it shows as quoted data.
 */
export function splitSignerWarnings(description: string): SignerDescription {
  const warnings: string[] = [];
  const kept: string[] = [];
  for (const line of description.split('\n')) {
    const text = line.startsWith(WARNING_PREFIX) ? line.slice(WARNING_PREFIX.length) : null;
    if (text !== null && isSignerWarning(text) && !warnings.includes(text)) {
      warnings.push(text);
    } else if (text === null || !isSignerWarning(text)) {
      kept.push(line);
    }
  }
  return { payloadDisplay: kept.join('\n'), warnings };
}
