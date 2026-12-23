import {
  BTC_HELD_BACK_MAX_SATS,
  type BtcCoinAsset,
  type BtcUtxoAssetIndexer,
  type UtxoIndexResult,
} from '@stackr/services';
import { escapeSiteText, type BtcPsbtOwnInput } from '@stackr/signer';

import { ProviderRpcError, RPC_ERROR_CODES } from '../rpc-errors.js';

/**
 * The Ordinals and Runes check for a PSBT a site asks this wallet to sign.
 *
 * The wallet's own Send flow never spends a coin that carries an inscription
 * or a rune without saying so. A site's PSBT picks its own inputs, and the
 * prompt values each one as plain bitcoin, so the same check runs here on the
 * wallet's inputs before the prompt is queued:
 *
 * - indexer checked the coin and found an asset: warn, naming it
 * - indexer checked the coin and found none: no warning
 * - indexer has not reported the coin: refuse
 * - indexer failed or could not be reached: refuse
 * - no indexer is set up: the Send flow's size rule, as warnings
 */

export const PSBT_NO_INDEXER_WARNING =
  'No Ordinals or Runes indexer is set up, so this wallet cannot check the coins this transaction spends. An inscription or rune on any of them would be spent with it.';

const MAX_LABEL_LENGTH = 80;
const MAX_ASSETS_NAMED = 3;

function refuse(message: string): never {
  throw new ProviderRpcError(RPC_ERROR_CODES.resourceUnavailable, message);
}

/** An asset label comes from the indexer, so it is quoted like site text. */
function quoteLabel(asset: BtcCoinAsset): string {
  const escaped = escapeSiteText(asset.label);
  const label =
    escaped.length > MAX_LABEL_LENGTH ? `${escaped.slice(0, MAX_LABEL_LENGTH)}...` : escaped;
  return `${asset.kind} "${label}"`;
}

function assetWarning(input: BtcPsbtOwnInput, assets: readonly BtcCoinAsset[]): string {
  const named = assets.slice(0, MAX_ASSETS_NAMED).map(quoteLabel).join(', ');
  const more =
    assets.length > MAX_ASSETS_NAMED ? ` and ${assets.length - MAX_ASSETS_NAMED} more` : '';
  return `Input ${input.index} spends a coin of yours that carries ${named}${more}. Signing can give it away.`;
}

function smallCoinWarning(input: BtcPsbtOwnInput): string {
  return `Input ${input.index} spends a coin of yours of ${input.amountSats.toString()} sats. A coin this small may carry an Ordinal or Rune, and signing can give it away.`;
}

/** Warnings for the wallet's own inputs under one indexer answer. Throws to refuse. */
export function psbtAssetWarnings(
  ownInputs: readonly BtcPsbtOwnInput[],
  indexResult: UtxoIndexResult
): string[] {
  if (ownInputs.length === 0) return [];

  if (indexResult.status === 'failed') {
    return refuse(
      'The Ordinals and Runes check failed, so the coins this transaction spends cannot be shown to be safe. Nothing was signed. Try again later.'
    );
  }

  if (indexResult.status === 'unconfigured') {
    return [
      PSBT_NO_INDEXER_WARNING,
      ...ownInputs
        .filter((input) => input.amountSats <= BTC_HELD_BACK_MAX_SATS)
        .map(smallCoinWarning),
    ];
  }

  const warnings: string[] = [];
  for (const input of ownInputs) {
    const assets = indexResult.byOutpoint.get(input.outpoint);
    if (assets === undefined) {
      return refuse(
        `The Ordinals and Runes check has not seen the coin input ${input.index} spends, so it cannot be shown to be safe. Nothing was signed. Wait for a confirmation and try again.`
      );
    }
    if (assets.length > 0) warnings.push(assetWarning(input, assets));
  }
  return warnings;
}

/** Ask the indexer about the wallet's address, then judge the wallet's own inputs. */
export async function checkPsbtOwnInputs(params: {
  ownInputs: readonly BtcPsbtOwnInput[];
  address: string;
  indexer: BtcUtxoAssetIndexer;
}): Promise<string[]> {
  if (params.ownInputs.length === 0) return [];
  let indexResult: UtxoIndexResult;
  try {
    indexResult = await params.indexer.fetchAddressUtxoAssets(params.address);
  } catch {
    indexResult = { status: 'failed', reason: 'The asset indexer could not be reached' };
  }
  return psbtAssetWarnings(params.ownInputs, indexResult);
}
