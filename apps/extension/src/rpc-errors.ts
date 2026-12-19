/**
 * Provider error codes shared by the background worker, the content bridge and
 * the inpage providers. EIP-1193 defines 4001, 4100, 4200 and 4900; the
 * negative codes are the JSON-RPC 2.0 ones.
 */
export const RPC_ERROR_CODES = {
  userRejected: 4001,
  unauthorized: 4100,
  unsupportedMethod: 4200,
  disconnected: 4900,
  invalidParams: -32602,
  internal: -32603,
  resourceUnavailable: -32002,
} satisfies Record<string, number>;

export type RpcErrorCode = (typeof RPC_ERROR_CODES)[keyof typeof RPC_ERROR_CODES];

const KNOWN_CODES: ReadonlySet<number> = new Set(Object.values(RPC_ERROR_CODES));

export function isRpcErrorCode(value: unknown): value is RpcErrorCode {
  return typeof value === 'number' && KNOWN_CODES.has(value);
}

export class ProviderRpcError extends Error {
  readonly code: RpcErrorCode;

  constructor(code: RpcErrorCode, message: string) {
    super(message);
    this.name = 'ProviderRpcError';
    this.code = code;
  }
}

/** Code to send for any thrown value: its own code, or internal error. */
export function rpcErrorCodeOf(err: unknown): RpcErrorCode {
  return err instanceof ProviderRpcError ? err.code : RPC_ERROR_CODES.internal;
}
