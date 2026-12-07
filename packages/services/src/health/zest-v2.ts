import { assertValidAddress } from '../address-guard.js';
import {
  bytesToHex,
  expectOk,
  serializeClarityArg,
  type ClarityArg,
  type ClarityValue,
} from './clarity.js';
import { callReadOnly, type CallReadDeps } from './hiro-call-read.js';

const ZEST_V2_DEPLOYER = 'SP1A27KFY4XERQCCRCARCYD1CC5N7M6688BSYADJ7';
const UNTRACKED_ACCOUNT = 600006n;
const ALL_POSITION_BITS = (1n << 128n) - 1n;

export interface ZestV2Position {
  address: string;
  collateralAssetCount: number;
  debtAssetCount: number;
}

function countActiveAssets(
  position: Record<string, ClarityValue>,
  key: 'collateral' | 'debt',
  quantityField: 'amount' | 'scaled',
): number {
  const list = position[key];
  if (list?.kind !== 'list' || list.values.length > 64) {
    throw new Error(`Zest V2: expected a vault ${key} list`);
  }

  const assets = new Set<bigint>();
  let count = 0;
  for (const entry of list.values) {
    if (entry.kind !== 'tuple') throw new Error(`Zest V2: invalid vault ${key} entry`);
    const id = entry.data.aid;
    const quantity = entry.data[quantityField];
    if (id?.kind !== 'uint' || id.value >= 64n || quantity?.kind !== 'uint') {
      throw new Error(`Zest V2: invalid vault ${key} asset or quantity`);
    }
    if (assets.has(id.value)) throw new Error(`Zest V2: duplicate vault ${key} asset`);
    assets.add(id.value);
    if (quantity.value > 0n) count++;
  }
  return count;
}

/**
 * Detect tracked collateral and debt independently of pricing. The vault walks
 * the account's own asset bitmap; the all-bits mask includes collateral still
 * held in disabled markets, while debt is already unfiltered by the vault.
 * This is a read-only position check, not a balance, risk estimate, or alert
 * source. The V2 data helper needs signed Pyth Lazer prices for risk and may
 * report zero USD totals without them even for an active position.
 *
 * Source: Zest mainnet v0-market-vault, get-position and lookup-collateral.
 */
export async function fetchZestV2Position(
  address: string,
  deps: CallReadDeps = {},
): Promise<ZestV2Position | null> {
  assertValidAddress('stx', address);
  const account = { kind: 'standard-principal', address } as const;
  const result = await callReadOnly(
    {
      contractAddress: ZEST_V2_DEPLOYER,
      contractName: 'v0-market-vault',
      functionName: 'get-position',
      functionArgs: [account, { kind: 'uint', value: ALL_POSITION_BITS }],
      sender: address,
    },
    deps,
  );
  return parseZestV2VaultPosition(result, account);
}

type PositionAccount = Extract<ClarityArg, { kind: 'standard-principal' | 'contract-principal' }>;

export function parseZestV2VaultPosition(
  result: ClarityValue,
  account: PositionAccount,
): ZestV2Position | null {
  if (
    result.kind === 'response' &&
    !result.ok &&
    result.value.kind === 'uint' &&
    result.value.value === UNTRACKED_ACCOUNT
  ) {
    return null;
  }

  const position = expectOk(result);
  if (position.kind !== 'tuple') throw new Error('Zest V2: expected a vault position tuple');
  const returnedAccount = position.data.account;
  if (
    returnedAccount?.kind !== 'principal' ||
    `0x${bytesToHex(returnedAccount.serialized)}` !== serializeClarityArg(account)
  ) {
    throw new Error('Zest V2: vault returned a different account');
  }
  const collateralAssetCount = countActiveAssets(position.data, 'collateral', 'amount');
  // Scaled debt is enough to detect an open loan, but it is not the total
  // amount owed (including interest) and must not be shown as that amount.
  const debtAssetCount = countActiveAssets(position.data, 'debt', 'scaled');
  return collateralAssetCount === 0 && debtAssetCount === 0
    ? null
    : {
        address: account.kind === 'standard-principal' ? account.address : account.contractId,
        collateralAssetCount,
        debtAssetCount,
      };
}
