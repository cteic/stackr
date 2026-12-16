import { base64, hex } from '@scure/base';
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

export function describeBtcPsbt(psbtBase64: string, ownXOnlyPublicKeyHex: string): string {
  try {
    const transaction = btc.Transaction.fromPSBT(base64.decode(psbtBase64), {
      allowUnknownOutputs: true,
    });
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
    return [
      net >= 0n
        ? `You send: ${formatUnits(net, 8, 'BTC')} including fee`
        : `You receive: ${formatUnits(-net, 8, 'BTC')}`,
      ...outputs,
      `Network fee: ${formatUnits(totalIn - totalOut, 8, 'BTC')}`,
    ].join('\n');
  } catch {
    throw new SignerError(
      signerErrorCodes.invalidPayload,
      'This Bitcoin transaction cannot be shown in full, so it cannot be approved'
    );
  }
}

export function describeStxTransaction(transactionHex: string): string {
  try {
    const transaction = deserializeTransaction(transactionHex);
    const { payload } = transaction;
    const lines: string[] = [];

    switch (payload.payloadType) {
      case PayloadType.TokenTransfer:
        lines.push(
          `Send ${formatUnits(payload.amount, 6, 'STX')} to ${cvToString(payload.recipient)}`
        );
        if (payload.memo.content !== '') lines.push(`Memo: ${payload.memo.content}`);
        break;
      case PayloadType.ContractCall:
        lines.push(
          `Call ${addressToString(payload.contractAddress)}.${payload.contractName.content}`,
          `Function: ${payload.functionName.content}`,
          ...payload.functionArgs.map((arg, index) => `Argument ${index + 1}: ${cvToString(arg)}`)
        );
        break;
      case PayloadType.SmartContract:
      case PayloadType.VersionedSmartContract:
        lines.push(`Deploy contract ${payload.contractName.content}`, payload.codeBody.content);
        break;
      default:
        throw new Error('unsupported payload');
    }

    if (payload.payloadType !== PayloadType.TokenTransfer) {
      for (const wire of transaction.postConditions.values) {
        lines.push(
          `Post-condition: ${JSON.stringify(wireToPostCondition(wire), (_key, value: unknown) =>
            typeof value === 'bigint' ? value.toString() : value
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
