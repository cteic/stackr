import { z } from 'zod';

import { DAPP_RPC_CHANNEL } from './bridge-messages.js';

export const WalletChainSchema = z.enum(['btc', 'stx', 'eth', 'sol', 'sui']);

/**
 * Every message that crosses an extension boundary is parsed with one of
 * these schemas: popup to background, content script to background, and the
 * replies that come back.
 */
export const POPUP_CHANNEL = 'stackr:popup';

export const BtcFeeTierSchema = z.enum(['slow', 'medium', 'fast']);

export const PopupCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('getState') }),
  z.object({ type: z.literal('createWallet'), password: z.string() }),
  z.object({ type: z.literal('importWallet'), password: z.string(), mnemonic: z.string() }),
  z.object({ type: z.literal('unlock'), password: z.string() }),
  z.object({ type: z.literal('lock') }),
  z.object({ type: z.literal('revealMnemonic'), password: z.string() }),
  z.object({ type: z.literal('resolveApproval'), id: z.string(), approved: z.boolean() }),
  z.object({ type: z.literal('revokeOrigin'), origin: z.string() }),
  z.object({
    type: z.literal('quoteSend'),
    chain: WalletChainSchema,
    recipient: z.string(),
    amountText: z.string(),
    feeTier: z.optional(BtcFeeTierSchema),
    memo: z.optional(z.string()),
    max: z.optional(z.boolean()),
  }),
  z.object({
    type: z.literal('confirmSend'),
    quoteId: z.string(),
    acknowledgeHeuristic: z.boolean(),
  }),
  z.object({ type: z.literal('rebroadcastSend'), retryId: z.string() }),
]);

export type PopupCommand = z.infer<typeof PopupCommandSchema>;

export const PopupEnvelopeSchema = z.object({ channel: z.literal(POPUP_CHANNEL) });

export const DappRpcMessageSchema = z.object({
  channel: z.literal(DAPP_RPC_CHANNEL),
  method: z.string(),
  params: z.optional(z.unknown()),
});

export const PopupResponseSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

const DerivedAccountSchema = z.object({
  chain: WalletChainSchema,
  index: z.number(),
  path: z.string(),
  address: z.string(),
  publicKey: z.string(),
});

export const PendingApprovalSchema = z.object({
  id: z.string(),
  origin: z.string(),
  kind: z.enum(['connect', 'sign']),
  chain: WalletChainSchema,
  chains: z.array(WalletChainSchema),
  method: z.string(),
  summary: z.string(),
  payloadDisplay: z.string(),
  warnings: z.array(z.string()),
  createdAt: z.string(),
});

export const PopupStateSchema = z.object({
  hasVault: z.boolean(),
  unlocked: z.boolean(),
  accounts: z.nullable(
    z.object({
      btc: DerivedAccountSchema,
      stx: DerivedAccountSchema,
      eth: DerivedAccountSchema,
      sol: DerivedAccountSchema,
      sui: DerivedAccountSchema,
    })
  ),
  pendingApprovals: z.array(PendingApprovalSchema),
  approvedOrigins: z.array(z.object({ origin: z.string(), chains: z.array(WalletChainSchema) })),
});

export type PopupStateSnapshot = z.infer<typeof PopupStateSchema>;

export const StateResultSchema = z.object({ state: PopupStateSchema });
export const CreateWalletResultSchema = z.object({
  state: PopupStateSchema,
  mnemonic: z.string(),
});
export const MnemonicResultSchema = z.object({ mnemonic: z.string() });

export const SendQuoteViewSchema = z.object({
  quoteId: z.string(),
  chain: WalletChainSchema,
  recipient: z.string(),
  /** The quoted amount as exact decimal text, so the form can show what Max chose. */
  amountText: z.optional(z.string()),
  amountLabel: z.string(),
  feeLabel: z.string(),
  details: z.array(z.object({ label: z.string(), value: z.string() })),
  totalLabel: z.string(),
  /** Shown above Confirm when coin protection is the size rule only. */
  protectionNotice: z.nullable(z.string()),
  /** Confirm stays disabled until the user ticks the notice. */
  requiresAcknowledgement: z.boolean(),
  /** Set on a max send: what the review explains about the amount. */
  maxNote: z.optional(z.string()),
  /** A plain one-line notice the review shows, such as a SOL send that empties the account. */
  notice: z.optional(z.string()),
});

export type SendQuoteView = z.infer<typeof SendQuoteViewSchema>;

export const SendOutcomeViewSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('accepted'),
    chain: WalletChainSchema,
    txid: z.string(),
    feeLabel: z.string(),
  }),
  z.object({ status: z.literal('rejected'), chain: WalletChainSchema, reason: z.string() }),
  z.object({
    status: z.literal('uncertain'),
    chain: WalletChainSchema,
    reason: z.string(),
    retryId: z.string(),
  }),
]);

export type SendOutcomeView = z.infer<typeof SendOutcomeViewSchema>;
