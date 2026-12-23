import { z } from 'zod';

import { ChainSchema } from './chain.js';
import { CurrencySchema } from './currency.js';

export const PriceSchema = z.object({
  chain: ChainSchema,
  usdPrice: z.number(),
  fiatPrice: z.number(),
  currency: CurrencySchema,
  change24h: z.number(),
  /** True when the source gave no 24h change and `change24h` is a stand-in 0. */
  change24hMissing: z.boolean().optional(),
  /**
   * True when the source gave no price in the requested currency and
   * `fiatPrice` repeats the USD price as a stand-in.
   */
  fiatPriceMissing: z.boolean().optional(),
  updatedAt: z.string().datetime(),
});

export type Price = z.infer<typeof PriceSchema>;

export const PriceHistoryPointSchema = z.object({
  timestamp: z.number(),
  price: z.number(),
});

export type PriceHistoryPoint = z.infer<typeof PriceHistoryPointSchema>;
