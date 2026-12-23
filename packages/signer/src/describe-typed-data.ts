import { SignerError, signerErrorCodes } from './errors.js';
import type { EthTypedDataField, EthTypedDataPayload } from './payloads.js';
import { escapeSiteText } from './site-text.js';

/**
 * A plain-text summary of EIP-712 typed data for an approval prompt.
 *
 * A signature covers only the fields named in `types`, starting from
 * `types[primaryType]`. Any other key in `message` is ignored by the hash, so
 * a site could add one, such as `note: "login only"`, to sit beside a real
 * `spender` and `value`. This reads the message through `types` and nothing
 * else: an unsigned key is never shown and never reaches the signer.
 *
 * Fails closed: a message that cannot be read in full through its types
 * throws, so it is never put in front of the user as a blind approval.
 */

export interface EthTypedDataDescription {
  /** What the signature covers, one field per line. Holds site-chosen text. */
  display: string;
  /** Warnings the wallet wrote about this request; never site text. */
  warnings: string[];
  /** The payload with every key the signature does not cover removed. */
  signable: EthTypedDataPayload;
}

export const ETH_TYPED_DATA_WARNINGS = {
  noChain: 'This request names no network, so the signature may be valid on any chain.',
  permit:
    'This is a token permit: signing lets the spender move your tokens with no transaction from you.',
  permit2:
    'This is a Permit2 approval: signing lets the spender move your tokens with no transaction from you.',
  operator: 'Signing lets the operator move every token you hold in this collection.',
  unlimited: 'The approved amount is unlimited.',
} as const;

/** The warning for a chain id that is not in the list below. */
export function unknownChainWarning(chainId: bigint): string {
  return `This request names chain id ${chainId.toString()}, a network this wallet does not know.`;
}

const KNOWN_CHAINS: ReadonlyMap<bigint, string> = new Map([
  [1n, 'Ethereum mainnet'],
  [10n, 'OP Mainnet'],
  [56n, 'BNB Smart Chain'],
  [100n, 'Gnosis'],
  [137n, 'Polygon'],
  [324n, 'zkSync Era'],
  [1337n, 'Hyperliquid order signing, also used by local test networks'],
  [8453n, 'Base'],
  [42161n, 'Arbitrum One'],
  [43114n, 'Avalanche C-Chain'],
  [59144n, 'Linea'],
  [84532n, 'Base Sepolia testnet'],
  [421614n, 'Arbitrum Sepolia testnet'],
  [534352n, 'Scroll'],
  [11155111n, 'Sepolia testnet'],
]);

const MAX_DEPTH = 8;
const MAX_LINES = 200;
const MAX_SHOWN_BYTES_HEX = 130;
/** No real token supply reaches this, so an amount at or above it is treated as unlimited. */
const UNLIMITED_FLOOR = 1n << 128n;

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})*$/;
const INTEGER_STRING_RE = /^(?:-?\d+|0x[0-9a-fA-F]+)$/;
const ARRAY_TYPE_RE = /^(.+)\[(\d*)\]$/;
const INTEGER_TYPE_RE = /^(u?)int(\d*)$/;
const FIXED_BYTES_TYPE_RE = /^bytes(\d+)$/;

const AMOUNT_FIELD_NAMES: ReadonlySet<string> = new Set(['value', 'amount', 'wad', 'allowance']);

function fail(): never {
  throw new SignerError(
    signerErrorCodes.invalidPayload,
    'This typed data cannot be shown in full, so it cannot be approved'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && INTEGER_STRING_RE.test(value)) return BigInt(value);
  return fail();
}

interface IntegerType {
  signed: boolean;
  bits: number;
}

function parseIntegerType(type: string): IntegerType | null {
  const match = INTEGER_TYPE_RE.exec(type);
  if (match === null) return null;
  const bits = match[2] === undefined || match[2] === '' ? 256 : Number(match[2]);
  if (bits < 8 || bits > 256 || bits % 8 !== 0) return fail();
  return { signed: match[1] !== 'u', bits };
}

function describeInteger(type: IntegerType, value: unknown): { text: string; amount: bigint } {
  const amount = toBigInt(value);
  const max = type.signed ? (1n << BigInt(type.bits - 1)) - 1n : (1n << BigInt(type.bits)) - 1n;
  const min = type.signed ? -(1n << BigInt(type.bits - 1)) : 0n;
  if (amount < min || amount > max) return fail();
  return { text: amount.toString(), amount };
}

function describeBytes(type: string, value: unknown): string {
  if (typeof value !== 'string' || !HEX_BYTES_RE.test(value)) return fail();
  const byteLength = (value.length - 2) / 2;
  const fixed = FIXED_BYTES_TYPE_RE.exec(type);
  if (fixed !== null) {
    const size = Number(fixed[1]);
    if (size < 1 || size > 32 || byteLength !== size) return fail();
  }
  if (value.length <= MAX_SHOWN_BYTES_HEX) return value;
  return `${value.slice(0, MAX_SHOWN_BYTES_HEX)}... (${byteLength} bytes)`;
}

interface Walk {
  types: Record<string, EthTypedDataField[]>;
  lines: string[];
  /** Amounts found in fields that name an allowance, with the bit size of each. */
  amounts: { amount: bigint; bits: number }[];
}

function pushLine(walk: Walk, line: string): void {
  if (walk.lines.length >= MAX_LINES) fail();
  walk.lines.push(line);
}

/**
 * Describe one value through its declared type and return the copy to sign.
 * Struct copies hold only the declared fields.
 */
function readValue(
  walk: Walk,
  type: string,
  value: unknown,
  path: string,
  name: string,
  depth: number
): unknown {
  if (depth > MAX_DEPTH) return fail();

  const array = ARRAY_TYPE_RE.exec(type);
  if (array !== null) {
    const elementType = array[1];
    if (elementType === undefined || !Array.isArray(value)) return fail();
    if (array[2] !== undefined && array[2] !== '' && value.length !== Number(array[2])) {
      return fail();
    }
    if (value.length === 0) pushLine(walk, `${path}: (empty list)`);
    return value.map((item: unknown, index) =>
      readValue(walk, elementType, item, `${path}[${index}]`, name, depth + 1)
    );
  }

  if (Object.hasOwn(walk.types, type)) {
    return readStruct(walk, type, value, path, depth + 1);
  }

  if (type === 'address') {
    if (typeof value !== 'string' || !ADDRESS_RE.test(value)) return fail();
    pushLine(walk, `${path}: ${value}`);
    return value;
  }
  if (type === 'bool') {
    if (typeof value !== 'boolean') return fail();
    pushLine(walk, `${path}: ${value ? 'true' : 'false'}`);
    return value;
  }
  if (type === 'string') {
    if (typeof value !== 'string') return fail();
    pushLine(walk, `${path}: "${escapeSiteText(value)}"`);
    return value;
  }
  if (type === 'bytes' || FIXED_BYTES_TYPE_RE.test(type)) {
    pushLine(walk, `${path}: ${describeBytes(type, value)}`);
    return value;
  }
  const integerType = parseIntegerType(type);
  if (integerType !== null) {
    const { text, amount } = describeInteger(integerType, value);
    if (AMOUNT_FIELD_NAMES.has(name)) walk.amounts.push({ amount, bits: integerType.bits });
    pushLine(walk, `${path}: ${text}`);
    return value;
  }
  return fail();
}

function readStruct(
  walk: Walk,
  typeName: string,
  value: unknown,
  path: string,
  depth: number
): Record<string, unknown> {
  const fields = walk.types[typeName];
  if (fields === undefined || !isRecord(value)) return fail();
  const copy: Record<string, unknown> = {};
  const seen = new Set<string>();
  for (const field of fields) {
    if (field.name === '__proto__' || seen.has(field.name)) return fail();
    seen.add(field.name);
    if (!Object.hasOwn(value, field.name)) return fail();
    const fieldPath = `${path === '' ? '' : `${path}.`}${escapeSiteText(field.name)}`;
    copy[field.name] = readValue(walk, field.type, value[field.name], fieldPath, field.name, depth);
  }
  return copy;
}

function describeChain(chainId: EthTypedDataPayload['domain']['chainId']): {
  line: string;
  warning: string | null;
} {
  if (chainId === undefined) {
    return { line: 'Network: none named', warning: ETH_TYPED_DATA_WARNINGS.noChain };
  }
  const id = BigInt(chainId);
  const known = KNOWN_CHAINS.get(id);
  if (known === undefined) {
    return {
      line: `Network: chain id ${id.toString()} (not known to this wallet)`,
      warning: unknownChainWarning(id),
    };
  }
  return { line: `Network: ${known} (chain id ${id.toString()})`, warning: null };
}

function fieldNames(fields: readonly EthTypedDataField[] | undefined): ReadonlySet<string> {
  return new Set((fields ?? []).map((field) => field.name));
}

/**
 * Warnings for data shaped like a token approval. The shape comes from the
 * field names in `types`, which the signature covers, so a site cannot keep
 * the approval and hide the shape.
 */
function approvalWarnings(
  payload: EthTypedDataPayload,
  message: Record<string, unknown>,
  amounts: Walk['amounts']
): string[] {
  const names = fieldNames(payload.types[payload.primaryType]);
  const warnings: string[] = [];

  const isPermit2 = names.has('spender') && (names.has('details') || names.has('permitted'));
  const isPermit =
    !isPermit2 &&
    names.has('spender') &&
    (names.has('owner') || names.has('holder')) &&
    (names.has('value') || names.has('allowed') || names.has('amount'));
  const isOperatorApproval =
    names.has('operator') && names.has('approved') && message.approved === true;

  if (isPermit2) warnings.push(ETH_TYPED_DATA_WARNINGS.permit2);
  if (isPermit) warnings.push(ETH_TYPED_DATA_WARNINGS.permit);
  if (isOperatorApproval) warnings.push(ETH_TYPED_DATA_WARNINGS.operator);

  if (isPermit || isPermit2) {
    const isUnlimited =
      (isPermit && message.allowed === true) ||
      amounts.some(
        ({ amount, bits }) => amount >= UNLIMITED_FLOOR || amount === (1n << BigInt(bits)) - 1n
      );
    if (isUnlimited) warnings.push(ETH_TYPED_DATA_WARNINGS.unlimited);
  }
  return warnings;
}

export function describeEthTypedData(
  payload: EthTypedDataPayload,
  account: string
): EthTypedDataDescription {
  if (!ADDRESS_RE.test(account)) return fail();
  const { domain } = payload;
  const chain = describeChain(domain.chainId);

  const lines: string[] = [`Account: ${account}`, chain.line];
  if (domain.name !== undefined) lines.push(`App: "${escapeSiteText(domain.name)}"`);
  if (domain.version !== undefined) lines.push(`Version: "${escapeSiteText(domain.version)}"`);
  if (domain.verifyingContract !== undefined) {
    lines.push(`Verifying contract: ${domain.verifyingContract}`);
  }
  if (domain.salt !== undefined) lines.push(`Salt: ${domain.salt}`);
  lines.push(`Type: ${escapeSiteText(payload.primaryType)}`);

  const warnings: string[] = chain.warning === null ? [] : [chain.warning];

  // A signature over the domain alone covers no message field.
  if (payload.primaryType === 'EIP712Domain') {
    return { display: lines.join('\n'), warnings, signable: { ...payload, message: {} } };
  }
  if (!Object.hasOwn(payload.types, payload.primaryType)) return fail();

  const walk: Walk = { types: payload.types, lines: [], amounts: [] };
  const message = readStruct(walk, payload.primaryType, payload.message, '', 0);
  lines.push(...walk.lines);
  warnings.push(...approvalWarnings(payload, message, walk.amounts));

  return { display: lines.join('\n'), warnings, signable: { ...payload, message } };
}
