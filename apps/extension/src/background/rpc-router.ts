import {
  describeBtcPsbt,
  describeStxTransaction,
  EthTypedDataPayloadSchema,
  type DerivedAccount,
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
  | 'sol_getAddress'
  | 'sol_signMessage'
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

function requireOrigin(origin: string): string {
  const trimmed = origin.trim();
  if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://localhost')) {
    throw new Error('Rejected RPC request from unverified or non-HTTPS origin');
  }
  return trimmed;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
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

  async function getAllAccounts(): Promise<Record<SignerChain, DerivedAccount>> {
    const [btc, stx, eth, sol, sui] = await Promise.all([
      deps.signer.getAccount('btc', 0),
      deps.signer.getAccount('stx', 0),
      deps.signer.getAccount('eth', 0),
      deps.signer.getAccount('sol', 0),
      deps.signer.getAccount('sui', 0),
    ]);
    return { btc, stx, eth, sol, sui };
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

      requireUnlocked();

      // Connection / address discovery methods
      if (
        method === 'eth_requestAccounts' ||
        method === 'getAddresses' ||
        method === 'btc_getAddresses' ||
        method === 'stx_getAddresses' ||
        method === 'sol_getAddress' ||
        method === 'sui_getAddress'
      ) {
        const returnForMethod = async () => {
          const all = await getAllAccounts();
          switch (method) {
            case 'eth_requestAccounts':
              return [all.eth.address];
            case 'btc_getAddresses':
              return {
                addresses: [
                  {
                    symbol: 'BTC',
                    type: 'p2tr',
                    address: all.btc.address,
                    publicKey: all.btc.publicKey,
                    derivationPath: all.btc.path,
                  },
                ],
              };
            case 'stx_getAddresses':
              return {
                addresses: [
                  {
                    symbol: 'STX',
                    address: all.stx.address,
                    publicKey: all.stx.publicKey,
                    derivationPath: all.stx.path,
                  },
                ],
              };
            case 'sol_getAddress':
              return { address: all.sol.address, publicKey: all.sol.publicKey };
            case 'sui_getAddress':
              return { address: all.sui.address, publicKey: all.sui.publicKey };
            case 'getAddresses':
            default:
              return {
                addresses: [
                  {
                    symbol: 'BTC',
                    type: 'p2tr',
                    address: all.btc.address,
                    publicKey: all.btc.publicKey,
                  },
                  {
                    symbol: 'STX',
                    address: all.stx.address,
                    publicKey: all.stx.publicKey,
                  },
                ],
              };
          }
        };

        if (approvedOrigins.has(origin)) {
          return returnForMethod();
        }

        const chain: SignerChain =
          method === 'eth_requestAccounts'
            ? 'eth'
            : method === 'stx_getAddresses'
              ? 'stx'
              : method === 'sol_getAddress'
                ? 'sol'
                : method === 'sui_getAddress'
                  ? 'sui'
                  : 'btc';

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

      // Signing methods — ALWAYS require explicit user approval in the queue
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

        case 'signPsbt': {
          const rec = asRecord(params);
          const psbtBase64 =
            typeof rec.psbtBase64 === 'string'
              ? rec.psbtBase64
              : typeof rec.hex === 'string'
                ? hexToBase64(rec.hex)
                : '';
          if (psbtBase64 === '') throw new Error('signPsbt requires psbtBase64');
          const { publicKey } = await deps.signer.getAccount('btc', 0);
          return enqueue(
            {
              origin,
              chain: 'btc',
              method,
              summary: 'Sign Bitcoin PSBT transaction',
              payloadDisplay: describeBtcPsbt(psbtBase64, publicKey),
            },
            () => deps.signer.signTransaction('btc', 0, { psbtBase64 })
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
            () => deps.signer.signMessage('sol', 0, message)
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
