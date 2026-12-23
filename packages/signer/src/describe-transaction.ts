import { base58, base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import {
  addressToString,
  cvToString,
  deserializeTransaction,
  PayloadType,
  PostConditionMode,
  wireToPostCondition,
} from '@stacks/transactions';

import { SignerError, signerErrorCodes } from './errors.js';
import { escapeSiteText, quoteSiteSource } from './site-text.js';

/**
 * Plain-text summaries of the exact bytes a signer is about to sign, for an
 * approval prompt. Both fail closed: a transaction that cannot be fully
 * described throws, so it is never put in front of the user as a blind approval.
 */

function formatUnits(amount: bigint, decimals: number, symbol: string): string {
  const digits = amount.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, -decimals);
  const fraction = digits.slice(-decimals).replace(/0+$/, '');
  return `${fraction === '' ? whole : `${whole}.${fraction}`} ${symbol}`;
}

function inputPrevout(
  input: ReturnType<btc.Transaction['getInput']>
): { script: Uint8Array; amount: bigint } | undefined {
  if (input.witnessUtxo !== undefined) return input.witnessUtxo;
  if (input.nonWitnessUtxo === undefined || input.index === undefined) return undefined;
  return input.nonWitnessUtxo.outputs[input.index];
}

/** Outputs such as OP_RETURN have no address, so the raw script is shown instead. */
function outputLabel(transaction: btc.Transaction, index: number, script: Uint8Array): string {
  const fallback = `script ${hex.encode(script)}`;
  try {
    return transaction.getOutputAddress(index) ?? fallback;
  } catch {
    return fallback;
  }
}

export function describeBtcPsbt(
  psbtBase64: string,
  ownXOnlyPublicKeyHex: string,
  options?: { signAtIndex?: number[] }
): string {
  try {
    const transaction = btc.Transaction.fromPSBT(base64.decode(psbtBase64), {
      allowUnknownOutputs: true,
    });
    if (options?.signAtIndex !== undefined) {
      if (options.signAtIndex.length === 0) {
        throw new Error('empty signAtIndex');
      }
      for (const index of options.signAtIndex) {
        if (!Number.isInteger(index) || index < 0 || index >= transaction.inputsLength) {
          throw new Error('signAtIndex out of range');
        }
      }
    }
    const ownScript = hex.encode(btc.p2tr(hex.decode(ownXOnlyPublicKeyHex)).script);

    let totalIn = 0n;
    let ownIn = 0n;
    for (let index = 0; index < transaction.inputsLength; index += 1) {
      const prevout = inputPrevout(transaction.getInput(index));
      if (prevout === undefined) throw new Error('input value missing');
      totalIn += prevout.amount;
      if (hex.encode(prevout.script) === ownScript) ownIn += prevout.amount;
    }

    let totalOut = 0n;
    let ownOut = 0n;
    const outputs: string[] = [];
    for (let index = 0; index < transaction.outputsLength; index += 1) {
      const { script, amount } = transaction.getOutput(index);
      if (script === undefined || amount === undefined) throw new Error('output incomplete');
      totalOut += amount;
      const isOwn = hex.encode(script) === ownScript;
      if (isOwn) ownOut += amount;
      const address = outputLabel(transaction, index, script);
      outputs.push(`${formatUnits(amount, 8, 'BTC')} to ${address}${isOwn ? ' (you)' : ''}`);
    }
    if (outputs.length === 0 || totalIn < totalOut) throw new Error('outputs exceed inputs');

    const net = ownIn - ownOut;
    const lines = [
      net >= 0n
        ? `You send: ${formatUnits(net, 8, 'BTC')} including fee`
        : `You receive: ${formatUnits(-net, 8, 'BTC')}`,
      ...outputs,
      `Network fee: ${formatUnits(totalIn - totalOut, 8, 'BTC')}`,
    ];
    if (options?.signAtIndex !== undefined) {
      const uniqueIndices = [...new Set(options.signAtIndex)].sort((a, b) => a - b);
      lines.push(`Signing inputs: ${uniqueIndices.join(', ')}`);
    }
    return lines.join('\n');
  } catch {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'This Bitcoin transaction cannot be shown in full, so it cannot be approved'
    );
  }
}

export interface BtcPsbtOwnInput {
  /** Position of the input in the transaction. */
  index: number;
  /** `<txid>:<vout>` of the coin the input spends, lowercase. */
  outpoint: string;
  amountSats: bigint;
}

/**
 * The inputs of a PSBT that spend this wallet's own coins, so the caller can
 * check each coin for an inscription or rune before it asks for a signature.
 * Fails closed like `describeBtcPsbt`: an input with no value or no outpoint
 * throws.
 */
export function listBtcPsbtOwnInputs(
  psbtBase64: string,
  ownXOnlyPublicKeyHex: string
): BtcPsbtOwnInput[] {
  try {
    const transaction = btc.Transaction.fromPSBT(base64.decode(psbtBase64), {
      allowUnknownOutputs: true,
    });
    const ownScript = hex.encode(btc.p2tr(hex.decode(ownXOnlyPublicKeyHex)).script);
    const own: BtcPsbtOwnInput[] = [];
    for (let index = 0; index < transaction.inputsLength; index += 1) {
      const input = transaction.getInput(index);
      const prevout = inputPrevout(input);
      if (prevout === undefined || input.txid === undefined || input.index === undefined) {
        throw new Error('input incomplete');
      }
      if (hex.encode(prevout.script) !== ownScript) continue;
      own.push({
        index,
        outpoint: `${hex.encode(input.txid)}:${input.index}`,
        amountSats: prevout.amount,
      });
    }
    return own;
  } catch {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'This Bitcoin transaction cannot be shown in full, so it cannot be approved'
    );
  }
}

const STX_MAINNET_TRANSACTION_VERSION = 0x00;
const STX_TESTNET_TRANSACTION_VERSION = 0x80;

/** Unknown versions throw, so a prompt never shows bytes for an unnamed network. */
function describeStxNetwork(transactionVersion: number): string {
  if (transactionVersion === STX_MAINNET_TRANSACTION_VERSION) return 'Network: Stacks mainnet';
  if (transactionVersion === STX_TESTNET_TRANSACTION_VERSION) return 'Network: Stacks testnet';
  throw new Error('unknown Stacks transaction version');
}

export function describeStxTransaction(transactionHex: string): string {
  try {
    const transaction = deserializeTransaction(transactionHex);
    const { payload } = transaction;
    const lines: string[] = [
      describeStxNetwork(transaction.transactionVersion),
      `Nonce: ${BigInt(transaction.auth.spendingCondition.nonce).toString()}`,
    ];

    switch (payload.payloadType) {
      case PayloadType.TokenTransfer:
        lines.push(
          `Send ${formatUnits(payload.amount, 6, 'STX')} to ${cvToString(payload.recipient)}`
        );
        if (payload.memo.content !== '') {
          lines.push(`Memo: ${escapeSiteText(payload.memo.content)}`);
        }
        break;
      case PayloadType.ContractCall:
        lines.push(
          `Call ${addressToString(payload.contractAddress)}.${escapeSiteText(payload.contractName.content)}`,
          `Function: ${escapeSiteText(payload.functionName.content)}`,
          ...payload.functionArgs.map(
            (arg, index) => `Argument ${index + 1}: ${escapeSiteText(cvToString(arg))}`
          )
        );
        break;
      case PayloadType.SmartContract:
      case PayloadType.VersionedSmartContract:
        lines.push(
          `Deploy contract ${escapeSiteText(payload.contractName.content)}`,
          'Contract source:',
          ...quoteSiteSource(payload.codeBody.content)
        );
        break;
      default:
        throw new Error('unsupported payload');
    }

    if (payload.payloadType !== PayloadType.TokenTransfer) {
      for (const wire of transaction.postConditions.values) {
        lines.push(
          `Post-condition: ${escapeSiteText(
            JSON.stringify(wireToPostCondition(wire), (_key, value: unknown) =>
              typeof value === 'bigint' ? value.toString() : value
            )
          )}`
        );
      }
      lines.push(
        transaction.postConditionMode === PostConditionMode.Deny
          ? 'Any other asset transfer is blocked'
          : 'WARNING: this transaction may move any asset in your account'
      );
    }
    lines.push(
      `Network fee: ${formatUnits(BigInt(transaction.auth.spendingCondition.fee), 6, 'STX')}`
    );
    return lines.join('\n');
  } catch {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'This Stacks transaction cannot be shown in full, so it cannot be approved'
    );
  }
}

const SOL_SYSTEM_PROGRAM = '11111111111111111111111111111111';
const SOL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SOL_TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SOL_ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const SOL_COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111';
const SOL_MEMO_PROGRAM_V1 = 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo';
const SOL_MEMO_PROGRAM_V2 = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

interface ByteCursor {
  bytes: Uint8Array;
  offset: number;
}

function readU8(cursor: ByteCursor): number {
  const value = cursor.bytes[cursor.offset];
  if (value === undefined) throw new Error('unexpected EOF');
  cursor.offset += 1;
  return value;
}

function readBytes(cursor: ByteCursor, length: number): Uint8Array {
  if (cursor.offset + length > cursor.bytes.length) throw new Error('unexpected EOF');
  const slice = cursor.bytes.subarray(cursor.offset, cursor.offset + length);
  cursor.offset += length;
  return slice;
}

function readCompactU16(cursor: ByteCursor): number {
  const b0 = readU8(cursor);
  if ((b0 & 0x80) === 0) return b0;
  const b1 = readU8(cursor);
  if (b1 === 0) throw new Error('non-canonical compact-u16');
  if ((b1 & 0x80) === 0) return (b0 & 0x7f) | ((b1 & 0x7f) << 7);
  const b2 = readU8(cursor);
  if (b2 === 0 || (b2 & 0xfc) !== 0) throw new Error('invalid compact-u16');
  return (b0 & 0x7f) | ((b1 & 0x7f) << 7) | (b2 << 14);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.length) throw new Error('u32 out of bounds');
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
  return view.getUint32(0, true);
}

function readU64LE(bytes: Uint8Array, offset: number): bigint {
  if (offset + 8 > bytes.length) throw new Error('u64 out of bounds');
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
  return view.getBigUint64(0, true);
}

function labelSolAccount(address: string, ownAddress?: string): string {
  return ownAddress !== undefined && address === ownAddress ? `${address} (you)` : address;
}

function describeSolInstruction(
  programId: string,
  accounts: string[],
  data: Uint8Array,
  ownAddress?: string
): string {
  const label = (addr: string | undefined): string => {
    if (addr === undefined) throw new Error('missing instruction account');
    return labelSolAccount(addr, ownAddress);
  };

  if (programId === SOL_SYSTEM_PROGRAM) {
    if (data.length < 4) throw new Error('truncated System Program instruction');
    const kind = readU32LE(data, 0);
    if (kind === 2 && data.length === 12 && accounts.length >= 2) {
      const lamports = readU64LE(data, 4);
      return `Send ${formatUnits(lamports, 9, 'SOL')} from ${label(accounts[0])} to ${label(accounts[1])}`;
    }
    if (kind === 0 && data.length === 52 && accounts.length >= 2) {
      const lamports = readU64LE(data, 4);
      const space = readU64LE(data, 12);
      const owner = base58.encode(data.subarray(20, 52));
      return `Create account ${label(accounts[1])} funded with ${formatUnits(lamports, 9, 'SOL')} from ${label(accounts[0])} (owner ${owner}, ${space} bytes)`;
    }
    if (kind === 1 && data.length === 36 && accounts.length >= 1) {
      const owner = base58.encode(data.subarray(4, 36));
      return `Assign account ${label(accounts[0])} to program ${owner}`;
    }
    if (kind === 11 && data.length >= 44 && accounts.length >= 3) {
      const lamports = readU64LE(data, 4);
      return `Send ${formatUnits(lamports, 9, 'SOL')} from ${label(accounts[0])} to ${label(accounts[2])} (with seed)`;
    }
    return `System Program instruction #${kind} (${data.length} bytes, accounts: ${accounts.map((a) => labelSolAccount(a, ownAddress)).join(', ')})`;
  }

  if (programId === SOL_TOKEN_PROGRAM || programId === SOL_TOKEN_2022_PROGRAM) {
    const tokenLabel = programId === SOL_TOKEN_2022_PROGRAM ? 'Token-2022' : 'SPL Token';
    const disc = data[0];
    if (disc === undefined) throw new Error('empty token instruction');
    if (disc === 3 && data.length === 9 && accounts.length >= 3) {
      const amount = readU64LE(data, 1);
      return `${tokenLabel} transfer: ${amount} raw units from ${label(accounts[0])} to ${label(accounts[1])} (authority ${label(accounts[2])})`;
    }
    if (disc === 12 && data.length === 10 && accounts.length >= 4) {
      const amount = readU64LE(data, 1);
      const decimals = data[9] ?? 0;
      return `${tokenLabel} transfer: ${formatUnits(amount, decimals, 'tokens')} (mint ${label(accounts[1])}) from ${label(accounts[0])} to ${label(accounts[2])}`;
    }
    if (disc === 4 && data.length === 9 && accounts.length >= 3) {
      const amount = readU64LE(data, 1);
      return `${tokenLabel} approve: ${amount} raw units to delegate ${label(accounts[1])} from ${label(accounts[0])}`;
    }
    if (disc === 13 && data.length === 10 && accounts.length >= 4) {
      const amount = readU64LE(data, 1);
      const decimals = data[9] ?? 0;
      return `${tokenLabel} approve: ${formatUnits(amount, decimals, 'tokens')} (mint ${label(accounts[1])}) to delegate ${label(accounts[2])}`;
    }
    if (disc === 9 && data.length === 1 && accounts.length >= 3) {
      return `${tokenLabel} close account ${label(accounts[0])} (destination ${label(accounts[1])})`;
    }
    if (disc === 5 && data.length === 1 && accounts.length >= 2) {
      return `${tokenLabel} revoke delegate on ${label(accounts[0])}`;
    }
    if (disc === 8 && data.length === 9 && accounts.length >= 3) {
      const amount = readU64LE(data, 1);
      return `${tokenLabel} burn: ${amount} raw units from ${label(accounts[0])} (mint ${label(accounts[1])})`;
    }
    if (disc === 15 && data.length === 10 && accounts.length >= 3) {
      const amount = readU64LE(data, 1);
      const decimals = data[9] ?? 0;
      return `${tokenLabel} burn: ${formatUnits(amount, decimals, 'tokens')} from ${label(accounts[0])} (mint ${label(accounts[1])})`;
    }
    if (disc === 6 && data.length >= 3 && accounts.length >= 2) {
      const authorityType = data[1] ?? 0;
      const hasNewAuthority = data[2] === 1;
      if (hasNewAuthority && data.length !== 35) throw new Error('malformed SetAuthority');
      if (!hasNewAuthority && data.length !== 3) throw new Error('malformed SetAuthority');
      const newAuthority = hasNewAuthority ? label(base58.encode(data.subarray(3, 35))) : 'nobody';
      return `${tokenLabel} set authority (type ${authorityType}) on ${label(accounts[0])} to ${newAuthority}`;
    }
    return `${tokenLabel} instruction #${disc} (${data.length} bytes, accounts: ${accounts.map((a) => labelSolAccount(a, ownAddress)).join(', ')})`;
  }

  if (programId === SOL_ATA_PROGRAM && accounts.length >= 4) {
    return `Create associated token account ${label(accounts[1])} for ${label(accounts[2])} (mint ${label(accounts[3])})`;
  }

  if (programId === SOL_COMPUTE_BUDGET_PROGRAM) {
    const disc = data[0];
    if (disc === 2 && data.length === 5) {
      return `Set compute unit limit: ${readU32LE(data, 1)}`;
    }
    if (disc === 3 && data.length === 9) {
      return `Set compute unit price: ${readU64LE(data, 1)} micro-lamports`;
    }
  }

  if (programId === SOL_MEMO_PROGRAM_V1 || programId === SOL_MEMO_PROGRAM_V2) {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
    return `Memo: ${escapeSiteText(text)}`;
  }

  const dataHex = hex.encode(data);
  const shownData = dataHex.length > 64 ? `${dataHex.slice(0, 64)}...` : dataHex;
  const shownAccounts =
    accounts.length > 0
      ? accounts.map((addr) => labelSolAccount(addr, ownAddress)).join(', ')
      : '(none)';
  return `Call program ${programId} (accounts: ${shownAccounts}; data ${data.length} bytes${shownData.length > 0 ? `: 0x${shownData}` : ''})`;
}

const SOL_TOKEN_WARNINGS: ReadonlyMap<number, string> = new Map([
  [4, 'lets a delegate move your tokens'],
  [5, 'changes who may move your tokens'],
  [6, 'changes the authority of a token account or mint'],
  [8, 'destroys tokens'],
  [9, 'closes a token account'],
  [13, 'lets a delegate move your tokens'],
  [15, 'destroys tokens'],
]);

/** Token instructions that move or create value in the expected way. */
const SOL_ROUTINE_TOKEN_INSTRUCTIONS: ReadonlySet<number> = new Set([3, 12]);

/** System Program instructions this wallet reads as routine: CreateAccount, Transfer, TransferWithSeed. */
const SOL_ROUTINE_SYSTEM_INSTRUCTIONS: ReadonlySet<number> = new Set([0, 2, 11]);

/**
 * A warning for any instruction that is not a plain transfer, so an unusual
 * request never reads as routine on the approval prompt. Null means routine.
 */
function solInstructionWarning(programId: string, data: Uint8Array): string | null {
  if (programId === SOL_SYSTEM_PROGRAM) {
    const kind = data.length >= 4 ? readU32LE(data, 0) : -1;
    if (SOL_ROUTINE_SYSTEM_INSTRUCTIONS.has(kind)) return null;
    return kind === 1
      ? 'hands control of an account to another program'
      : 'is a System Program instruction this wallet does not recognise';
  }
  if (programId === SOL_TOKEN_PROGRAM || programId === SOL_TOKEN_2022_PROGRAM) {
    const disc = data[0] ?? -1;
    if (SOL_ROUTINE_TOKEN_INSTRUCTIONS.has(disc)) return null;
    return SOL_TOKEN_WARNINGS.get(disc) ?? 'is a token instruction this wallet does not recognise';
  }
  if (
    programId === SOL_ATA_PROGRAM ||
    programId === SOL_COMPUTE_BUDGET_PROGRAM ||
    programId === SOL_MEMO_PROGRAM_V1 ||
    programId === SOL_MEMO_PROGRAM_V2
  ) {
    return null;
  }
  return 'calls a program this wallet cannot read';
}

/**
 * Decode and describe a serialized Solana transaction message (legacy or v0)
 * before asking the user to approve it. Fails closed on malformed messages,
 * unsupported versions, trailing bytes, or v0 address table lookups that
 * cannot be resolved offline.
 */
export function describeSolTransaction(messageBase64: string, ownAddress?: string): string {
  try {
    const bytes = base64.decode(messageBase64);
    if (bytes.length < 4) throw new Error('message too short');

    const cursor: ByteCursor = { bytes, offset: 0 };
    const firstByte = bytes[0];
    if (firstByte === undefined) throw new Error('empty message');

    let versionLabel = 'legacy';
    let isVersioned = false;
    if ((firstByte & 0x80) !== 0) {
      const version = firstByte & 0x7f;
      if (version !== 0) throw new Error(`unsupported message version ${version}`);
      isVersioned = true;
      versionLabel = 'v0';
      cursor.offset = 1;
    }

    const numRequiredSignatures = readU8(cursor);
    const numReadonlySignedAccounts = readU8(cursor);
    const numReadonlyUnsignedAccounts = readU8(cursor);
    if (numRequiredSignatures < 1 || numReadonlySignedAccounts > numRequiredSignatures) {
      throw new Error('invalid message header');
    }

    const accountCount = readCompactU16(cursor);
    if (
      accountCount < numRequiredSignatures ||
      numReadonlyUnsignedAccounts > accountCount - numRequiredSignatures
    ) {
      throw new Error('invalid account count');
    }

    const accountKeys: string[] = [];
    for (let i = 0; i < accountCount; i += 1) {
      accountKeys.push(base58.encode(readBytes(cursor, 32)));
    }

    const recentBlockhash = base58.encode(readBytes(cursor, 32));
    const instructionCount = readCompactU16(cursor);
    if (instructionCount < 1) throw new Error('transaction has no instructions');

    const instructions: Array<{ programId: string; accounts: string[]; data: Uint8Array }> = [];
    for (let i = 0; i < instructionCount; i += 1) {
      const programIdIndex = readU8(cursor);
      const programId = accountKeys[programIdIndex];
      if (programId === undefined) throw new Error('program index out of bounds');

      const accIdxCount = readCompactU16(cursor);
      const ixAccounts: string[] = [];
      for (let j = 0; j < accIdxCount; j += 1) {
        const accIdx = readU8(cursor);
        const acc = accountKeys[accIdx];
        if (acc === undefined) throw new Error('account index out of bounds');
        ixAccounts.push(acc);
      }

      const dataLen = readCompactU16(cursor);
      const data = readBytes(cursor, dataLen);
      instructions.push({ programId, accounts: ixAccounts, data });
    }

    if (isVersioned) {
      const lookupCount = readCompactU16(cursor);
      if (lookupCount > 0) {
        throw new Error('address table lookups cannot be resolved offline');
      }
    }

    if (cursor.offset !== bytes.length) {
      throw new Error('unexpected trailing bytes in Solana message');
    }

    const requiredSigners = accountKeys.slice(0, numRequiredSignatures);
    if (ownAddress !== undefined && !requiredSigners.includes(ownAddress)) {
      throw new SignerError(
        signerErrorCodes.invalidPayload,
        'This Solana transaction does not require a signature from your account'
      );
    }

    const feePayer = accountKeys[0];
    if (feePayer === undefined) throw new Error('missing fee payer');

    const lines = [
      `Solana ${versionLabel} transaction (${instructions.length} ${instructions.length === 1 ? 'instruction' : 'instructions'})`,
      `Fee payer: ${labelSolAccount(feePayer, ownAddress)}`,
      ...instructions.map(
        (ix, idx) =>
          `${idx + 1}. ${describeSolInstruction(ix.programId, ix.accounts, ix.data, ownAddress)}`
      ),
      `Recent blockhash: ${recentBlockhash}`,
    ];
    instructions.forEach((ix, idx) => {
      const warning = solInstructionWarning(ix.programId, ix.data);
      if (warning !== null) lines.push(`WARNING: instruction ${idx + 1} ${warning}`);
    });
    return lines.join('\n');
  } catch (err) {
    if (err instanceof SignerError) {
      throw err;
    }
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'This Solana transaction cannot be shown in full, so it cannot be approved'
    );
  }
}
