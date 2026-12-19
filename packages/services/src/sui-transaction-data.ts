import { base58 } from '@scure/base';

/**
 * Minimal BCS encoder and verifier for the one Sui transaction this wallet
 * builds: a native SUI transfer. The layout follows the Sui TypeScript SDK's
 * BCS definitions (`packages/sui/src/bcs/bcs.ts` and `transactions.ts`):
 *
 *   TransactionData::V1 {
 *     kind: TransactionKind::ProgrammableTransaction { inputs, commands },
 *     sender: Address,
 *     gasData: { payment: Vec<ObjectRef>, owner: Address, price: u64, budget: u64 },
 *     expiration: TransactionExpiration,
 *   }
 *
 * Enum tags and vector lengths are ULEB128; integers are little-endian.
 */

export interface SuiObjectRef {
  objectId: string;
  version: bigint;
  digest: string;
}

export interface SuiTransferTransactionParams {
  sender: string;
  recipient: string;
  amountMist: bigint;
  gasPayment: readonly SuiObjectRef[];
  gasPriceMist: bigint;
  gasBudgetMist: bigint;
}

export interface SuiTransferExpectation {
  sender: string;
  recipient: string;
  amountMist: bigint;
  gasBudgetMist: bigint;
  /** When set, the gas price in the bytes must equal it. */
  gasPriceMist?: bigint;
  /** When set, every gas payment coin must be one of these object IDs. */
  gasPaymentObjectIds?: readonly string[];
}

const MAX_U64 = (1n << 64n) - 1n;
const ADDRESS_BYTES = 32;
const ADDRESS_RE = /^0x[0-9a-fA-F]{64}$/;
/** Sui caps gas payment at 256 coin objects per transaction. */
const MAX_GAS_PAYMENT_OBJECTS = 256;

const TRANSACTION_DATA_V1 = 0;
const KIND_PROGRAMMABLE = 0;
const CALL_ARG_PURE = 0;
const ARG_GAS_COIN = 0;
const ARG_INPUT = 1;
const ARG_RESULT = 2;
const ARG_NESTED_RESULT = 3;
const COMMAND_TRANSFER_OBJECTS = 1;
const COMMAND_SPLIT_COINS = 2;
const EXPIRATION_NONE = 0;
const EXPIRATION_EPOCH = 1;

export class SuiTransactionMismatchError extends Error {
  constructor(detail: string) {
    super(`SUI transaction bytes do not match the transfer you entered: ${detail}`);
    this.name = 'SuiTransactionMismatchError';
  }
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

function uleb128(value: number): number[] {
  const out: number[] = [];
  let rest = value;
  do {
    let byte = rest & 0x7f;
    rest = Math.floor(rest / 128);
    if (rest !== 0) byte |= 0x80;
    out.push(byte);
  } while (rest !== 0);
  return out;
}

function u64Le(value: bigint): number[] {
  if (value < 0n || value > MAX_U64) throw new Error('value does not fit in u64');
  const out: number[] = [];
  let rest = value;
  for (let i = 0; i < 8; i += 1) {
    out.push(Number(rest & 0xffn));
    rest >>= 8n;
  }
  return out;
}

function u16Le(value: number): number[] {
  return [value & 0xff, (value >> 8) & 0xff];
}

export function suiAddressToBytes(address: string): Uint8Array {
  if (!ADDRESS_RE.test(address)) throw new Error(`Invalid Sui address ${address}`);
  const out = new Uint8Array(ADDRESS_BYTES);
  for (let i = 0; i < ADDRESS_BYTES; i += 1) {
    out[i] = Number.parseInt(address.slice(2 + i * 2, 4 + i * 2), 16);
  }
  return out;
}

function bytesToSuiAddress(bytes: Uint8Array): string {
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function digestBytes(digest: string): Uint8Array {
  const bytes = base58.decode(digest);
  if (bytes.length !== 32) throw new Error('Sui object digest must be 32 bytes');
  return bytes;
}

/**
 * Encode a native SUI transfer exactly as the Sui TypeScript SDK does for
 * `tx.splitCoins(tx.gas, [amount])` then `tx.transferObjects([coin], recipient)`.
 */
export function encodeSuiTransferTransactionData(params: SuiTransferTransactionParams): Uint8Array {
  if (params.amountMist <= 0n) throw new Error('SUI transfer amount must be positive');
  if (params.gasBudgetMist <= 0n) throw new Error('SUI gas budget must be positive');
  if (params.gasPriceMist <= 0n) throw new Error('SUI gas price must be positive');
  if (params.gasPayment.length === 0 || params.gasPayment.length > MAX_GAS_PAYMENT_OBJECTS) {
    throw new Error('SUI gas payment needs between 1 and 256 coins');
  }

  const recipient = suiAddressToBytes(params.recipient);
  const sender = suiAddressToBytes(params.sender);
  const out: number[] = [TRANSACTION_DATA_V1, KIND_PROGRAMMABLE];

  // inputs: [Pure(recipient), Pure(amount)]
  out.push(...uleb128(2));
  out.push(CALL_ARG_PURE, ...uleb128(ADDRESS_BYTES), ...recipient);
  out.push(CALL_ARG_PURE, ...uleb128(8), ...u64Le(params.amountMist));

  // commands: [SplitCoins(GasCoin, [Input(1)]), TransferObjects([Result(0)], Input(0))]
  out.push(...uleb128(2));
  out.push(COMMAND_SPLIT_COINS, ARG_GAS_COIN, ...uleb128(1), ARG_INPUT, ...u16Le(1));
  out.push(
    COMMAND_TRANSFER_OBJECTS,
    ...uleb128(1),
    ARG_RESULT,
    ...u16Le(0),
    ARG_INPUT,
    ...u16Le(0)
  );

  out.push(...sender);

  out.push(...uleb128(params.gasPayment.length));
  for (const coin of params.gasPayment) {
    const digest = digestBytes(coin.digest);
    out.push(...suiAddressToBytes(coin.objectId), ...u64Le(coin.version));
    out.push(...uleb128(digest.length), ...digest);
  }
  out.push(...sender, ...u64Le(params.gasPriceMist), ...u64Le(params.gasBudgetMist));
  out.push(EXPIRATION_NONE);

  return Uint8Array.from(out);
}

// ---------------------------------------------------------------------------
// Decoding (only the shapes a plain transfer can take; anything else throws)
// ---------------------------------------------------------------------------

type SuiArgument =
  | { kind: 'GasCoin' }
  | { kind: 'Input'; index: number }
  | { kind: 'Result'; index: number }
  | { kind: 'NestedResult'; index: number; nested: number };

type SuiCommand =
  | { kind: 'SplitCoins'; coin: SuiArgument; amounts: SuiArgument[] }
  | { kind: 'TransferObjects'; objects: SuiArgument[]; address: SuiArgument };

export interface DecodedSuiTransactionData {
  /** Pure input bytes, in input order. */
  pureInputs: Uint8Array[];
  commands: SuiCommand[];
  sender: string;
  gasPayment: SuiObjectRef[];
  gasOwner: string;
  gasPriceMist: bigint;
  gasBudgetMist: bigint;
  expiration: { kind: 'None' } | { kind: 'Epoch'; epoch: bigint };
}

class Reader {
  private offset = 0;

  constructor(private readonly bytes: Uint8Array) {}

  u8(): number {
    const value = this.bytes[this.offset];
    if (value === undefined) throw new Error('unexpected end of Sui transaction bytes');
    this.offset += 1;
    return value;
  }

  take(length: number): Uint8Array {
    if (this.offset + length > this.bytes.length) {
      throw new Error('unexpected end of Sui transaction bytes');
    }
    const slice = this.bytes.slice(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  uleb(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const byte = this.u8();
      result += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) break;
      shift += 7;
      if (shift > 28) throw new Error('ULEB128 value too large');
    }
    return result;
  }

  u16(): number {
    const [a, b] = this.take(2);
    return (a ?? 0) | ((b ?? 0) << 8);
  }

  u64(): bigint {
    const bytes = this.take(8);
    let value = 0n;
    for (let i = 7; i >= 0; i -= 1) value = (value << 8n) | BigInt(bytes[i] ?? 0);
    return value;
  }

  done(): boolean {
    return this.offset === this.bytes.length;
  }
}

function readArgument(reader: Reader): SuiArgument {
  const tag = reader.uleb();
  if (tag === ARG_GAS_COIN) return { kind: 'GasCoin' };
  if (tag === ARG_INPUT) return { kind: 'Input', index: reader.u16() };
  if (tag === ARG_RESULT) return { kind: 'Result', index: reader.u16() };
  if (tag === ARG_NESTED_RESULT) {
    return { kind: 'NestedResult', index: reader.u16(), nested: reader.u16() };
  }
  throw new Error(`unknown Sui argument tag ${tag}`);
}

function readArguments(reader: Reader): SuiArgument[] {
  const count = reader.uleb();
  const out: SuiArgument[] = [];
  for (let i = 0; i < count; i += 1) out.push(readArgument(reader));
  return out;
}

export function decodeSuiTransactionData(bytes: Uint8Array): DecodedSuiTransactionData {
  const reader = new Reader(bytes);
  if (reader.uleb() !== TRANSACTION_DATA_V1) throw new Error('unsupported TransactionData version');
  if (reader.uleb() !== KIND_PROGRAMMABLE) {
    throw new Error('not a programmable transaction');
  }

  const pureInputs: Uint8Array[] = [];
  const inputCount = reader.uleb();
  for (let i = 0; i < inputCount; i += 1) {
    const tag = reader.uleb();
    if (tag !== CALL_ARG_PURE) throw new Error('transaction uses an object input');
    pureInputs.push(reader.take(reader.uleb()));
  }

  const commands: SuiCommand[] = [];
  const commandCount = reader.uleb();
  for (let i = 0; i < commandCount; i += 1) {
    const tag = reader.uleb();
    if (tag === COMMAND_SPLIT_COINS) {
      commands.push({
        kind: 'SplitCoins',
        coin: readArgument(reader),
        amounts: readArguments(reader),
      });
    } else if (tag === COMMAND_TRANSFER_OBJECTS) {
      const objects = readArguments(reader);
      commands.push({ kind: 'TransferObjects', objects, address: readArgument(reader) });
    } else {
      throw new Error(`transaction uses command ${tag}, which a transfer never needs`);
    }
  }

  const sender = bytesToSuiAddress(reader.take(ADDRESS_BYTES));
  const gasPayment: SuiObjectRef[] = [];
  const paymentCount = reader.uleb();
  for (let i = 0; i < paymentCount; i += 1) {
    const objectId = bytesToSuiAddress(reader.take(ADDRESS_BYTES));
    const version = reader.u64();
    const digest = base58.encode(reader.take(reader.uleb()));
    gasPayment.push({ objectId, version, digest });
  }
  const gasOwner = bytesToSuiAddress(reader.take(ADDRESS_BYTES));
  const gasPriceMist = reader.u64();
  const gasBudgetMist = reader.u64();

  const expirationTag = reader.uleb();
  let expiration: DecodedSuiTransactionData['expiration'];
  if (expirationTag === EXPIRATION_NONE) expiration = { kind: 'None' };
  else if (expirationTag === EXPIRATION_EPOCH) expiration = { kind: 'Epoch', epoch: reader.u64() };
  else throw new Error(`unsupported transaction expiration ${expirationTag}`);

  if (!reader.done()) throw new Error('trailing bytes after Sui TransactionData');

  return {
    pureInputs,
    commands,
    sender,
    gasPayment,
    gasOwner,
    gasPriceMist,
    gasBudgetMist,
    expiration,
  };
}

function readU64Input(bytes: Uint8Array | undefined): bigint | null {
  if (bytes === undefined || bytes.length !== 8) return null;
  let value = 0n;
  for (let i = 7; i >= 0; i -= 1) value = (value << 8n) | BigInt(bytes[i] ?? 0);
  return value;
}

function inputIndex(arg: SuiArgument | undefined): number | null {
  return arg?.kind === 'Input' ? arg.index : null;
}

/**
 * Throw unless `bytes` is exactly a transfer of `amountMist` from `sender` to
 * `recipient`, paid from the gas coin, with the expected gas budget. Any extra
 * command, object input or recipient makes it throw.
 */
export function verifySuiTransferTransactionData(
  bytes: Uint8Array,
  expected: SuiTransferExpectation
): DecodedSuiTransactionData {
  let decoded: DecodedSuiTransactionData;
  try {
    decoded = decodeSuiTransactionData(bytes);
  } catch (err) {
    throw new SuiTransactionMismatchError(err instanceof Error ? err.message : 'unreadable');
  }

  const sender = expected.sender.toLowerCase();
  if (decoded.sender !== sender) throw new SuiTransactionMismatchError('sender differs');
  if (decoded.gasOwner !== sender) throw new SuiTransactionMismatchError('gas owner differs');
  if (decoded.gasBudgetMist !== expected.gasBudgetMist) {
    throw new SuiTransactionMismatchError('gas budget differs');
  }
  if (expected.gasPriceMist !== undefined && decoded.gasPriceMist !== expected.gasPriceMist) {
    throw new SuiTransactionMismatchError('gas price differs');
  }
  if (expected.gasPaymentObjectIds !== undefined) {
    const allowed = new Set(expected.gasPaymentObjectIds.map((id) => id.toLowerCase()));
    if (!decoded.gasPayment.every((coin) => allowed.has(coin.objectId))) {
      throw new SuiTransactionMismatchError('gas payment uses an unexpected coin');
    }
  }

  const [split, transfer, ...rest] = decoded.commands;
  if (split?.kind !== 'SplitCoins' || transfer?.kind !== 'TransferObjects' || rest.length > 0) {
    throw new SuiTransactionMismatchError('commands are not a single split and transfer');
  }
  if (split.coin.kind !== 'GasCoin' || split.amounts.length !== 1) {
    throw new SuiTransactionMismatchError('split does not take one amount from the gas coin');
  }
  const amount = readU64Input(decoded.pureInputs[inputIndex(split.amounts[0]) ?? -1]);
  if (amount !== expected.amountMist) throw new SuiTransactionMismatchError('amount differs');

  const [moved, ...otherObjects] = transfer.objects;
  const movesSplitCoin =
    (moved?.kind === 'Result' && moved.index === 0) ||
    (moved?.kind === 'NestedResult' && moved.index === 0 && moved.nested === 0);
  if (!movesSplitCoin || otherObjects.length > 0) {
    throw new SuiTransactionMismatchError('transfer does not move only the split coin');
  }
  const recipient = decoded.pureInputs[inputIndex(transfer.address) ?? -1];
  if (
    recipient === undefined ||
    recipient.length !== ADDRESS_BYTES ||
    bytesToSuiAddress(recipient) !== expected.recipient.toLowerCase()
  ) {
    throw new SuiTransactionMismatchError('recipient differs');
  }

  return decoded;
}
