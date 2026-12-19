import {
  describeBtcPsbt,
  describeSolTransaction,
  describeStxTransaction,
  EthTypedDataPayloadSchema,
  SolTransactionPayloadSchema,
  type SignerChain,
  type StackrSigner,
} from '@stackr/signer';

/**
 * Multi-chain RPC router for the Stackr MV3 extension background service worker.
 *
 * Implements Leather/WBIP-004 (BTC), SIP-030 (STX), EIP-1193/EIP-6963 (ETH),
 * and SOL/SUI methods behind browser-verified `sender.origin` permission grants
 * and an explicit pending-approval queue.
 */
export type SupportedRpcMethod =
  | 'getAddresses'
  | 'leather_getAddresses'
  | 'leather_signMessage'
  | 'leather_signPsbt'
  | 'signMessage'
  | 'btc_getAddresses'
  | 'btc_signMessage'
  | 'signPsbt'
  | 'stx_getAddresses'
  | 'stx_signMessage'
  | 'stx_signTransaction'
  | 'eth_requestAccounts'
  | 'eth_accounts'
  | 'eth_chainId'
  | 'personal_sign'
  | 'eth_signTypedData_v4'
  | 'sol_connect'
  | 'sol_getAddress'
  | 'sol_signMessage'
  | 'sol_signTransaction'
  | 'sui_getAddress'
  | 'sui_signMessage';

export interface PendingApproval {
  id: string;
  origin: string;
  chain: SignerChain;
  method: SupportedRpcMethod;
  summary: string;
  payloadDisplay: string;
  createdAt: string;
}

interface QueuedEntry {
  approval: PendingApproval;
  execute: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

export interface RpcRouter {
  isOriginApproved(origin: string): boolean;
  approveOrigin(origin: string): void;
  revokeOrigin(origin: string): void;
  listApprovedOrigins(): string[];
  listPendingApprovals(): PendingApproval[];
  resolveApproval(id: string, approved: boolean): Promise<void>;
  handleRpc(input: { origin: string; method: string; params?: unknown }): Promise<unknown>;
}

const DEFAULT_ETH_CHAIN_ID = '0x1';

type ConnectMethod =
  | 'eth_requestAccounts'
  | 'getAddresses'
  | 'leather_getAddresses'
  | 'btc_getAddresses'
  | 'stx_getAddresses'
  | 'sol_connect'
  | 'sol_getAddress'
  | 'sui_getAddress';

function requireOrigin(origin: string): string {
  const trimmed = origin.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Rejected RPC request from unverified or non-HTTPS origin');
  }
  const isHttps = parsed.protocol === 'https:';
  const isLoopbackHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (
    (!isHttps && !isLoopbackHttp) ||
    parsed.pathname !== '/' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new Error('Rejected RPC request from unverified or non-HTTPS origin');
  }
  return parsed.origin;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function resolveConnectChain(method: ConnectMethod): SignerChain {
  switch (method) {
    case 'eth_requestAccounts':
      return 'eth';
    case 'stx_getAddresses':
      return 'stx';
    case 'sol_connect':
    case 'sol_getAddress':
      return 'sol';
    case 'sui_getAddress':
      return 'sui';
    case 'getAddresses':
    case 'leather_getAddresses':
    case 'btc_getAddresses':
      return 'btc';
  }
}

function isConnectMethod(method: string): method is ConnectMethod {
  return (
    method === 'eth_requestAccounts' ||
    method === 'getAddresses' ||
    method === 'leather_getAddresses' ||
    method === 'btc_getAddresses' ||
    method === 'stx_getAddresses' ||
    method === 'sol_connect' ||
    method === 'sol_getAddress' ||
    method === 'sui_getAddress'
  );
}

function extractPsbtBase64(rec: Record<string, unknown>): string {
  if (typeof rec.psbtBase64 === 'string' && rec.psbtBase64.length > 0) {
    return rec.psbtBase64;
  }
  if (typeof rec.hex === 'string' && rec.hex.length > 0) {
    return hexToBase64(rec.hex);
  }
  return '';
}

function base64ToHex(value: string): string {
  const binary = atob(value);
  let out = '';
  for (let i = 0; i < binary.length; i += 1) {
    out += binary.charCodeAt(i).toString(16).padStart(2, '0');
  }
  return out;
}

function parseSignAtIndex(value: unknown, method: string): number[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${method} signAtIndex must be a non-negative integer or array of indices`);
    }
    return [value];
  }
  if (Array.isArray(value) && value.length > 0) {
    const indices: number[] = [];
    for (const item of value) {
      if (typeof item !== 'number' || !Number.isInteger(item) || item < 0) {
        throw new Error(`${method} signAtIndex must be a non-negative integer or array of indices`);
      }
      indices.push(item);
    }
    return indices;
  }
  throw new Error(`${method} signAtIndex must be a non-negative integer or array of indices`);
}

function validateLeatherSignMessageParams(
  rec: Record<string, unknown>,
  method: string
): { targetChain: 'btc' | 'stx'; message: string } {
  const message = typeof rec.message === 'string' ? rec.message : '';
  if (message === '') {
    throw new Error(`${method} requires a non-empty message`);
  }

  if (rec.account !== undefined && rec.account !== 0) {
    throw new Error(`${method} only supports account index 0`);
  }

  if (rec.chain !== undefined && rec.chain !== 'btc' && rec.chain !== 'stx') {
    throw new Error(`Unsupported ${method} chain: ${String(rec.chain)}`);
  }
  if (rec.symbol !== undefined && rec.symbol !== 'BTC' && rec.symbol !== 'STX') {
    throw new Error(`Unsupported ${method} symbol: ${String(rec.symbol)}`);
  }

  const targetChain: 'btc' | 'stx' =
    rec.chain === 'stx' || rec.symbol === 'STX' || rec.network === 'stacks' ? 'stx' : 'btc';

  if (targetChain === 'btc') {
    if (rec.network !== undefined && rec.network !== 'mainnet' && rec.network !== 'bitcoin') {
      throw new Error(`Unsupported ${method} network: ${String(rec.network)}`);
    }
    if (rec.type !== undefined && rec.type !== 'bip322') {
      throw new Error(`Unsupported ${method} signature type: ${String(rec.type)}`);
    }
    if (rec.paymentType !== undefined && rec.paymentType !== 'p2tr') {
      throw new Error(`Unsupported ${method} paymentType: ${String(rec.paymentType)}`);
    }
  } else {
    if (rec.network !== undefined && rec.network !== 'mainnet' && rec.network !== 'stacks') {
      throw new Error(`Unsupported ${method} network: ${String(rec.network)}`);
    }
    if (rec.type !== undefined) {
      throw new Error(`Unsupported ${method} signature type for Stacks: ${String(rec.type)}`);
    }
    if (rec.paymentType !== undefined) {
      throw new Error(`Unsupported ${method} paymentType for Stacks: ${String(rec.paymentType)}`);
    }
  }

  return { targetChain, message };
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toHexDecodeUtf8(maybeHex: string): string {
  if (!maybeHex.startsWith('0x') || maybeHex.length % 2 !== 0) {
    return maybeHex;
  }
  const hexBody = maybeHex.slice(2);
  if (!/^[0-9a-fA-F]+$/.test(hexBody)) return maybeHex;
  const bytes = new Uint8Array(hexBody.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hexBody.slice(i * 2, i * 2 + 2), 16);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Decoding these bytes would change them, and the signature would not match.
    throw new Error('Stackr Wallet can only sign readable text messages');
  }
}

function hexToBase64(value: string): string {
  if (!/^(?:[0-9a-fA-F]{2})+$/.test(value)) return '';
  let binary = '';
  for (let i = 0; i < value.length; i += 2) {
    binary += String.fromCharCode(Number.parseInt(value.slice(i, i + 2), 16));
  }
  return btoa(binary);
}

export function createRpcRouter(deps: {
  signer: StackrSigner;
  isUnlocked: () => boolean;
  makeId?: () => string;
  /** Called once per queued request, so the caller can open the prompt. */
  onApprovalQueued?: () => void;
}): RpcRouter {
  const approvedOrigins = new Set<string>();
  const pending = new Map<string, QueuedEntry>();
  let seq = 0;

  const makeId =
    deps.makeId ??
    (() => {
      seq += 1;
      return `req-${Date.now()}-${seq}`;
    });

  function requireUnlocked(): void {
    if (!deps.isUnlocked()) {
      throw new Error('Stackr Wallet is locked. Unlock the extension to continue.');
    }
  }

  async function requireOwnEthAccount(requested: unknown): Promise<string> {
    const { address } = await deps.signer.getAccount('eth', 0);
    if (typeof requested !== 'string' || requested.toLowerCase() !== address.toLowerCase()) {
      throw new Error('The requested account does not belong to this wallet');
    }
    return address;
  }

  function enqueue(
    approval: Omit<PendingApproval, 'id' | 'createdAt'>,
    execute: () => Promise<unknown>
  ): Promise<unknown> {
    const id = makeId();
    const fullApproval: PendingApproval = {
      ...approval,
      id,
      createdAt: new Date().toISOString(),
    };
    return new Promise((resolve, reject) => {
      pending.set(id, { approval: fullApproval, execute, resolve, reject });
      deps.onApprovalQueued?.();
    });
  }

  return {
    isOriginApproved: (origin) => approvedOrigins.has(origin),
    approveOrigin(origin) {
      approvedOrigins.add(requireOrigin(origin));
    },
    revokeOrigin(origin) {
      approvedOrigins.delete(origin);
    },
    listApprovedOrigins: () => [...approvedOrigins],
    listPendingApprovals: () => [...pending.values()].map((entry) => entry.approval),

    async resolveApproval(id, approved) {
      const entry = pending.get(id);
      if (entry === undefined) return;
      pending.delete(id);
      if (!approved) {
        entry.reject(new Error('User rejected request'));
        return;
      }
      try {
        const result = await entry.execute();
        entry.resolve(result);
      } catch (err) {
        entry.reject(err instanceof Error ? err : new Error('Signing failed'));
      }
    },

    async handleRpc({ origin: rawOrigin, method, params }) {
      const origin = requireOrigin(rawOrigin);

      if (method === 'eth_chainId') {
        return DEFAULT_ETH_CHAIN_ID;
      }

      if (method === 'eth_accounts') {
        if (!deps.isUnlocked() || !approvedOrigins.has(origin)) return [];
        const eth = await deps.signer.getAccount('eth', 0);
        return [eth.address];
      }

      if (method === 'sol_connect' && asRecord(params).onlyIfTrusted === true) {
        if (!deps.isUnlocked() || !approvedOrigins.has(origin)) {
          throw new Error('Origin is not trusted for silent Solana connection');
        }
        const sol = await deps.signer.getAccount('sol', 0);
        return { address: sol.address, publicKey: sol.publicKey };
      }

      requireUnlocked();

      // Connection / address discovery methods
      if (isConnectMethod(method)) {
        const returnForMethod = async () => {
          switch (method) {
            case 'eth_requestAccounts': {
              const eth = await deps.signer.getAccount('eth', 0);
              return [eth.address];
            }
            case 'btc_getAddresses': {
              const btc = await deps.signer.getAccount('btc', 0);
              return {
                addresses: [
                  {
                    symbol: 'BTC',
                    type: 'p2tr',
                    address: btc.address,
                    publicKey: btc.publicKey,
                    derivationPath: btc.path,
                  },
                ],
              };
            }
            case 'stx_getAddresses': {
              const stx = await deps.signer.getAccount('stx', 0);
              return {
                addresses: [
                  {
                    symbol: 'STX',
                    address: stx.address,
                    publicKey: stx.publicKey,
                    derivationPath: stx.path,
                  },
                ],
              };
            }
            case 'sol_connect':
            case 'sol_getAddress': {
              const sol = await deps.signer.getAccount('sol', 0);
              return { address: sol.address, publicKey: sol.publicKey };
            }
            case 'sui_getAddress': {
              const sui = await deps.signer.getAccount('sui', 0);
              return { address: sui.address, publicKey: sui.publicKey };
            }
            case 'getAddresses':
            case 'leather_getAddresses': {
              const [btc, stx] = await Promise.all([
                deps.signer.getAccount('btc', 0),
                deps.signer.getAccount('stx', 0),
              ]);
              return {
                addresses: [
                  {
                    symbol: 'BTC',
                    type: 'p2tr',
                    address: btc.address,
                    publicKey: btc.publicKey,
                    derivationPath: btc.path,
                  },
                  {
                    symbol: 'STX',
                    address: stx.address,
                    publicKey: stx.publicKey,
                    derivationPath: stx.path,
                  },
                ],
              };
            }
          }
        };

        if (approvedOrigins.has(origin)) {
          return returnForMethod();
        }

        const chain = resolveConnectChain(method);

        return enqueue(
          {
            origin,
            chain,
            method,
            summary: `Connect ${origin} to view your wallet addresses`,
            payloadDisplay: `Allow ${origin} to read public addresses`,
          },
          async () => {
            approvedOrigins.add(origin);
            return returnForMethod();
          }
        );
      }

      if (!approvedOrigins.has(origin)) {
        throw new Error(`Origin ${origin} is not connected. Call a connect method first.`);
      }

      // Signing methods ALWAYS require explicit user approval in the queue
      switch (method) {
        case 'btc_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('btc_signMessage requires a non-empty message');
          return enqueue(
            {
              origin,
              chain: 'btc',
              method,
              summary: 'Sign Bitcoin message (BIP-340)',
              payloadDisplay: message,
            },
            () => deps.signer.signMessage('btc', 0, message)
          );
        }

        case 'signMessage':
        case 'leather_signMessage': {
          const rec = asRecord(params);
          const { targetChain, message } = validateLeatherSignMessageParams(rec, method);
          const summary =
            targetChain === 'stx'
              ? 'Sign Stacks message (SIP-018)'
              : 'Sign Bitcoin message (BIP-322)';
          return enqueue(
            {
              origin,
              chain: targetChain,
              method,
              summary,
              payloadDisplay: message,
            },
            async () => {
              const [account, signed] = await Promise.all([
                deps.signer.getAccount(targetChain, 0),
                targetChain === 'btc'
                  ? deps.signer.signMessage('btc', 0, message, { format: 'bip322' })
                  : deps.signer.signMessage('stx', 0, message),
              ]);
              return {
                signature: signed.signature,
                publicKey: signed.publicKey,
                address: account.address,
                message,
              };
            }
          );
        }

        case 'signPsbt': {
          const rec = asRecord(params);
          const psbtBase64 = extractPsbtBase64(rec);
          if (psbtBase64 === '') throw new Error('signPsbt requires psbtBase64 or hex');
          const signAtIndex = parseSignAtIndex(rec.signAtIndex, method);
          const { publicKey } = await deps.signer.getAccount('btc', 0);
          const payloadDisplay = describeBtcPsbt(
            psbtBase64,
            publicKey,
            signAtIndex !== undefined ? { signAtIndex } : undefined
          );
          return enqueue(
            {
              origin,
              chain: 'btc',
              method,
              summary: 'Sign Bitcoin PSBT transaction',
              payloadDisplay,
            },
            () =>
              deps.signer.signTransaction('btc', 0, {
                psbtBase64,
                ...(signAtIndex !== undefined ? { signAtIndex } : {}),
              })
          );
        }

        case 'leather_signPsbt': {
          const rec = asRecord(params);
          const psbtBase64 = extractPsbtBase64(rec);
          if (psbtBase64 === '') throw new Error('leather_signPsbt requires psbtBase64 or hex');
          if (rec.broadcast === true) {
            throw new Error('leather_signPsbt does not support automatic broadcast');
          }
          if (rec.account !== undefined && rec.account !== 0) {
            throw new Error('leather_signPsbt only supports account index 0');
          }
          if (rec.network !== undefined && rec.network !== 'mainnet' && rec.network !== 'bitcoin') {
            throw new Error(`Unsupported leather_signPsbt network: ${String(rec.network)}`);
          }
          const signAtIndex = parseSignAtIndex(rec.signAtIndex, method);
          const { publicKey } = await deps.signer.getAccount('btc', 0);
          const payloadDisplay = describeBtcPsbt(
            psbtBase64,
            publicKey,
            signAtIndex !== undefined ? { signAtIndex } : undefined
          );
          return enqueue(
            {
              origin,
              chain: 'btc',
              method,
              summary: 'Sign Bitcoin PSBT transaction',
              payloadDisplay,
            },
            async () => {
              const signed = await deps.signer.signTransaction('btc', 0, {
                psbtBase64,
                ...(signAtIndex !== undefined ? { signAtIndex } : {}),
                finalize: false,
              });
              if (signed.kind === 'transaction') {
                return {
                  ...signed,
                  hex: base64ToHex(signed.signedTransaction),
                };
              }
              return signed;
            }
          );
        }

        case 'stx_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('stx_signMessage requires a non-empty message');
          return enqueue(
            {
              origin,
              chain: 'stx',
              method,
              summary: 'Sign Stacks message (SIP-018)',
              payloadDisplay: message,
            },
            () => deps.signer.signMessage('stx', 0, message)
          );
        }

        case 'stx_signTransaction': {
          const rec = asRecord(params);
          const transactionHex = typeof rec.transactionHex === 'string' ? rec.transactionHex : '';
          if (transactionHex === '') {
            throw new Error('stx_signTransaction requires transactionHex');
          }
          return enqueue(
            {
              origin,
              chain: 'stx',
              method,
              summary: 'Sign Stacks transaction',
              payloadDisplay: describeStxTransaction(transactionHex),
            },
            () => deps.signer.signTransaction('stx', 0, { transactionHex })
          );
        }

        case 'personal_sign': {
          const arr = asArray(params);
          const rawMsg = typeof arr[0] === 'string' ? arr[0] : '';
          if (rawMsg === '') throw new Error('personal_sign requires a message');
          const decoded = toHexDecodeUtf8(rawMsg);
          await requireOwnEthAccount(arr[1]);
          return enqueue(
            {
              origin,
              chain: 'eth',
              method,
              summary: 'Sign Ethereum message (EIP-191)',
              payloadDisplay: decoded,
            },
            async () => (await deps.signer.signMessage('eth', 0, decoded)).signature
          );
        }

        case 'eth_signTypedData_v4': {
          const arr = asArray(params);
          const rawData = arr[1];
          const parsedJson: unknown =
            typeof rawData === 'string' ? (JSON.parse(rawData) as unknown) : rawData;
          const typedData = EthTypedDataPayloadSchema.parse(parsedJson);
          const account = await requireOwnEthAccount(arr[0]);
          return enqueue(
            {
              origin,
              chain: 'eth',
              method,
              summary: `Sign typed data (${typedData.primaryType})`,
              payloadDisplay: JSON.stringify(
                { account, domain: typedData.domain, message: typedData.message },
                (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value),
                2
              ),
            },
            async () => (await deps.signer.signTypedData('eth', 0, typedData)).signature
          );
        }

        case 'sol_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('sol_signMessage requires a message');
          return enqueue(
            {
              origin,
              chain: 'sol',
              method,
              summary: 'Sign Solana message',
              payloadDisplay: message,
            },
            async () => {
              const [account, signed] = await Promise.all([
                deps.signer.getAccount('sol', 0),
                deps.signer.signMessage('sol', 0, message),
              ]);
              return {
                signature: signed.signature,
                publicKey: signed.publicKey,
                address: account.address,
              };
            }
          );
        }

        case 'sol_signTransaction': {
          const rec = asRecord(params);
          const parsed = SolTransactionPayloadSchema.safeParse({
            messageBase64: rec.messageBase64,
          });
          if (!parsed.success) {
            throw new Error('sol_signTransaction requires a valid base64 messageBase64 payload');
          }
          const { messageBase64 } = parsed.data;
          const { address } = await deps.signer.getAccount('sol', 0);
          const payloadDisplay = describeSolTransaction(messageBase64, address);
          return enqueue(
            {
              origin,
              chain: 'sol',
              method,
              summary: 'Sign Solana transaction',
              payloadDisplay,
            },
            async () => {
              const [account, signed] = await Promise.all([
                deps.signer.getAccount('sol', 0),
                deps.signer.signTransaction('sol', 0, { messageBase64 }),
              ]);
              if (signed.kind === 'signature') {
                return {
                  ...signed,
                  address: account.address,
                };
              }
              return signed;
            }
          );
        }

        case 'sui_signMessage': {
          const rec = asRecord(params);
          const message = typeof rec.message === 'string' ? rec.message : '';
          if (message === '') throw new Error('sui_signMessage requires a message');
          return enqueue(
            {
              origin,
              chain: 'sui',
              method,
              summary: 'Sign Sui personal message',
              payloadDisplay: message,
            },
            () => deps.signer.signMessage('sui', 0, message)
          );
        }

        default:
          throw new Error(`Unsupported RPC method: ${method}`);
      }
    },
  };
}
