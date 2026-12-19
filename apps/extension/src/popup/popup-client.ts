import type { z } from 'zod';

import { getChromeApi } from '../chrome-types.js';
import { POPUP_CHANNEL, PopupResponseSchema, type PopupCommand } from '../messages.js';

/**
 * Send one command to the background worker and parse the reply. A reply that
 * does not match `schema` is an error, never a silently wrong value.
 */
export async function sendPopupCommand<TSchema extends z.ZodType>(
  command: PopupCommand,
  schema: TSchema
): Promise<z.infer<TSchema>> {
  const raw = await getChromeApi().runtime.sendMessage({ channel: POPUP_CHANNEL, ...command });
  const envelope = PopupResponseSchema.safeParse(raw);
  if (!envelope.success) {
    throw new Error('Stackr Wallet background did not respond. Close and reopen the popup.');
  }
  if (!envelope.data.ok) {
    throw new Error(envelope.data.error);
  }
  const data = schema.safeParse(envelope.data.data);
  if (!data.success) {
    throw new Error('Stackr Wallet background sent an unexpected reply.');
  }
  return data.data;
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message.length > 0 ? err.message : fallback;
}
