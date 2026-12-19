import { chainMeta } from '@stackr/models';
import {
  estimateSuiTransferFee,
  estimateTaprootVbytes,
  fetchBtcFeeRates,
  fetchEthFeeData,
  fetchStxTransferFeeRate,
  SOL_BASE_FEE_LAMPORTS,
  type BtcFeeRates,
  type EthFeeData,
  type SuiFeeEstimate,
} from '@stackr/services';
import type { SignerChain } from '@stackr/signer';

import { parseDecimalBaseUnits, type BtcFeeTier } from '../background/send.js';

export interface ExtensionFeePreview {
  feeLabel: string;
  totalDebitLabel: string;
}

export interface EstimateExtensionTransferPreviewParams {
  chain: SignerChain;
  amountText: string;
  feeTier: BtcFeeTier;
  getBtcFeeRates?: () => Promise<BtcFeeRates>;
  getStxFeeMicroStx?: () => Promise<bigint>;
  getEthFeeData?: () => Promise<EthFeeData>;
  getSolFeeLamports?: () => Promise<bigint>;
  getSuiFeeEstimate?: () => Promise<SuiFeeEstimate>;
}

export function formatBaseUnitsExact(units: bigint, decimals: number): string {
  if (decimals <= 0) return units.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const frac = (units % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac.length > 0 ? `${whole.toString()}.${frac}` : whole.toString();
}

export async function estimateExtensionTransferPreview(
  params: EstimateExtensionTransferPreviewParams
): Promise<ExtensionFeePreview> {
  const { decimals } = chainMeta[params.chain];
  const amountUnits = parseDecimalBaseUnits(params.amountText, decimals);
  if (amountUnits === null || amountUnits <= 0n) {
    throw new Error(`Enter a valid positive ${params.chain.toUpperCase()} amount`);
  }

  switch (params.chain) {
    case 'btc': {
      const rates = await (params.getBtcFeeRates ?? fetchBtcFeeRates)();
      const rate = rates[params.feeTier];
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error('Could not determine a valid BTC fee rate');
      }
      const feeSats = BigInt(Math.ceil(estimateTaprootVbytes(1, 2) * rate));
      const totalSats = amountUnits + feeSats;
      return {
        feeLabel: `${formatBaseUnitsExact(feeSats, 8)} BTC (${feeSats.toString()} sats @ ${rate} sat/vB)`,
        totalDebitLabel: `${formatBaseUnitsExact(totalSats, 8)} BTC`,
      };
    }
    case 'stx': {
      const feeMicroStx = await (params.getStxFeeMicroStx ?? fetchStxTransferFeeRate)();
      if (feeMicroStx < 0n) {
        throw new Error('Could not determine a valid STX transfer fee');
      }
      const totalMicroStx = amountUnits + feeMicroStx;
      return {
        feeLabel: `${formatBaseUnitsExact(feeMicroStx, 6)} STX (${feeMicroStx.toString()} uSTX)`,
        totalDebitLabel: `${formatBaseUnitsExact(totalMicroStx, 6)} STX`,
      };
    }
    case 'eth': {
      const feeData = await (params.getEthFeeData ?? fetchEthFeeData)();
      if (feeData.estimatedFeeWei < 0n || feeData.maxFeeWei < 0n) {
        throw new Error('Could not determine a valid ETH gas fee');
      }
      const totalEstimatedWei = amountUnits + feeData.estimatedFeeWei;
      return {
        feeLabel: `${formatBaseUnitsExact(feeData.estimatedFeeWei, 18)} ETH (max ${formatBaseUnitsExact(feeData.maxFeeWei, 18)} ETH)`,
        totalDebitLabel: `${formatBaseUnitsExact(totalEstimatedWei, 18)} ETH`,
      };
    }
    case 'sol': {
      const feeLamports = await (
        params.getSolFeeLamports ?? (() => Promise.resolve(SOL_BASE_FEE_LAMPORTS))
      )();
      if (feeLamports < 0n) {
        throw new Error('Could not determine a valid SOL transfer fee');
      }
      const totalLamports = amountUnits + feeLamports;
      return {
        feeLabel: `${formatBaseUnitsExact(feeLamports, 9)} SOL (${feeLamports.toString()} lamports)`,
        totalDebitLabel: `${formatBaseUnitsExact(totalLamports, 9)} SOL`,
      };
    }
    case 'sui': {
      const suiFee = await (params.getSuiFeeEstimate ?? estimateSuiTransferFee)();
      if (suiFee.estimatedFeeMist < 0n || suiFee.gasBudgetMist < 0n) {
        throw new Error('Could not determine a valid SUI gas estimate');
      }
      const totalMist = amountUnits + suiFee.estimatedFeeMist;
      return {
        feeLabel: `~${formatBaseUnitsExact(suiFee.estimatedFeeMist, 9)} SUI (max ${formatBaseUnitsExact(suiFee.gasBudgetMist, 9)} SUI)`,
        totalDebitLabel: `~${formatBaseUnitsExact(totalMist, 9)} SUI`,
      };
    }
  }
}
