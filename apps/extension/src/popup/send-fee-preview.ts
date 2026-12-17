import {
  estimateTaprootVbytes,
  fetchBtcFeeRates,
  fetchStxTransferFeeRate,
  type BtcFeeRates,
} from '@stackr/services';

import { parseDecimalBaseUnits, type BtcFeeTier } from '../background/send.js';

export interface ExtensionFeePreview {
  feeLabel: string;
  totalDebitLabel: string;
}

export function formatBaseUnitsExact(units: bigint, decimals: number): string {
  if (decimals <= 0) return units.toString();
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const frac = (units % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac.length > 0 ? `${whole.toString()}.${frac}` : whole.toString();
}

export async function estimateExtensionTransferPreview(params: {
  chain: 'btc' | 'stx';
  amountText: string;
  feeTier: BtcFeeTier;
  getBtcFeeRates?: () => Promise<BtcFeeRates>;
  getStxFeeMicroStx?: () => Promise<bigint>;
}): Promise<ExtensionFeePreview> {
  const decimals = params.chain === 'btc' ? 8 : 6;
  const amountUnits = parseDecimalBaseUnits(params.amountText, decimals);
  if (amountUnits === null || amountUnits <= 0n) {
    throw new Error(`Enter a valid positive ${params.chain.toUpperCase()} amount`);
  }

  if (params.chain === 'btc') {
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
