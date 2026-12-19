import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  describeHyperliquidSigningError,
  parsePositiveDecimalInput,
  resolveConfiguredHyperliquidBuilder,
  resolveInjectedEvmProvider,
  resolveLimitPriceInput,
  signAndApproveHyperliquidBuilderFee,
  subscribeEvmAccountChanges,
  type Eip1193Provider,
} from './hyperliquid-wallet';

describe('resolveLimitPriceInput and parsePositiveDecimalInput', () => {
  it('uses markPx only when the limit price input is blank', () => {
    expect(resolveLimitPriceInput('', 95_000)).toEqual({
      valid: true,
      price: 95_000,
      error: null,
    });
    expect(resolveLimitPriceInput('   ', 95_000)).toEqual({
      valid: true,
      price: 95_000,
      error: null,
    });
  });

  it('rejects invalid non-empty limit prices instead of silently falling back to markPx', () => {
    for (const bad of ['0', '-50', 'abc', '95000abc', '1.2.3', 'NaN']) {
      const result = resolveLimitPriceInput(bad, 95_000);
      expect(result.valid).toBe(false);
      expect(result.price).toBeNull();
      expect(result.error).toMatch(/positive limit price/i);
    }
  });

  it('parses strictly valid positive decimals and rejects trailing junk', () => {
    expect(parsePositiveDecimalInput('0.01')).toBe(0.01);
    expect(parsePositiveDecimalInput('.5')).toBe(0.5);
    expect(parsePositiveDecimalInput('95000.25')).toBe(95000.25);
    expect(parsePositiveDecimalInput('0.01abc')).toBeNull();
    expect(parsePositiveDecimalInput('0')).toBeNull();
    expect(parsePositiveDecimalInput('-1')).toBeNull();
  });
});

describe('subscribeEvmAccountChanges', () => {
  it('syncs account changes, handles disconnects, and removes its listener on cleanup', () => {
    const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
    const provider: Eip1193Provider = {
      request: vi.fn(),
      on(event, listener) {
        let set = handlers.get(event);
        if (set === undefined) {
          set = new Set();
          handlers.set(event, set);
        }
        set.add(listener);
      },
      removeListener(event, listener) {
        handlers.get(event)?.delete(listener);
      },
    };

    const seen: Array<string | null> = [];
    const unsubscribe = subscribeEvmAccountChanges(provider, (acct) => seen.push(acct));
    const addr1 = '0x1111111111111111111111111111111111111111';
    const addr2 = '0x2222222222222222222222222222222222222222';

    for (const fn of handlers.get('accountsChanged') ?? []) fn([addr1]);
    for (const fn of handlers.get('accountsChanged') ?? []) fn([addr2]);
    for (const fn of handlers.get('accountsChanged') ?? []) fn([]);

    expect(seen).toEqual([addr1, addr2, null]);

    unsubscribe();
    for (const fn of handlers.get('accountsChanged') ?? []) fn([addr1]);
    expect(seen).toEqual([addr1, addr2, null]);
  });
});

describe('resolveConfiguredHyperliquidBuilder', () => {
  const builder = '0xABCDEF1234567890abcdef1234567890ABCDEF12';
  afterEach(() => vi.unstubAllEnvs());

  it('stays off unless a valid builder address is configured', () => {
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS', '');
    expect(resolveConfiguredHyperliquidBuilder()).toBeNull();
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS', '0x123');
    expect(resolveConfiguredHyperliquidBuilder()).toBeNull();
  });

  it.each([
    ['50', 50, '0.05%'],
    ['100', 100, '0.1%'],
    ['0', 0, '0%'],
    ['101', 50, '0.05%'],
    ['-1', 50, '0.05%'],
    ['abc', 50, '0.05%'],
  ])('asks approval for exactly the fee it charges: %s', (configured, fee, maxFeeRate) => {
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_ADDRESS', builder);
    vi.stubEnv('NEXT_PUBLIC_HYPERLIQUID_BUILDER_FEE_TENTHS_BPS', configured);
    expect(resolveConfiguredHyperliquidBuilder()).toEqual({
      config: { b: builder.toLowerCase(), f: fee },
      maxFeeRate,
    });
  });
});

describe('signAndApproveHyperliquidBuilderFee', () => {
  const account = '0x1111111111111111111111111111111111111111';
  const builder = '0xabcdef1234567890abcdef1234567890abcdef12';
  afterEach(() => vi.restoreAllMocks());

  it('signs and submits the same fee terms', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', response: { type: 'default' } }), {
        headers: { 'content-type': 'application/json' },
      })
    );
    const request = vi.fn(async (args: { method: string; params?: unknown[] }) => {
      if (args.method === 'eth_chainId') return '0x66eee';
      return `0x${'aa'.repeat(32)}${'bb'.repeat(32)}1b`;
    });
    await signAndApproveHyperliquidBuilderFee({
      provider: { request },
      account,
      builder,
      maxFeeRate: '0.05%',
      isTestnet: true,
      nonce: 1_700_000_000_000,
    });
    const terms = { maxFeeRate: '0.05%', builder, hyperliquidChain: 'Testnet' };
    const signCall = request.mock.calls.find(([req]) => req.method === 'eth_signTypedData_v4');
    const [signer, payload] = signCall?.[0].params ?? [];
    expect(signer).toBe(account);
    expect(JSON.parse(String(payload))).toMatchObject({ message: terms });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ action: terms });
  });

  it('says the user cancelled when they reject the network switch', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const request = vi.fn(async (args: { method: string; params?: unknown[] }) => {
      if (args.method === 'eth_chainId') return '0x1';
      if (args.method === 'wallet_switchEthereumChain') {
        throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
      }
      return null;
    });

    await expect(
      signAndApproveHyperliquidBuilderFee({
        provider: { request },
        account,
        builder,
        maxFeeRate: '0.05%',
        isTestnet: true,
      })
    ).rejects.toThrow('You cancelled the network switch in your wallet.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('switches chain or fails cleanly when wallet network does not match builder approval chain', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const request = vi.fn(async (args: { method: string; params?: unknown[] }) => {
      if (args.method === 'eth_chainId') return '0x1';
      if (args.method === 'wallet_switchEthereumChain') {
        throw new Error('user rejected switch');
      }
      return null;
    });

    await expect(
      signAndApproveHyperliquidBuilderFee({
        provider: { request },
        account,
        builder,
        maxFeeRate: '0.05%',
        isTestnet: true,
      })
    ).rejects.toThrow(/Arbitrum Sepolia/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits nothing when the wallet returns no signature', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    await expect(
      signAndApproveHyperliquidBuilderFee({
        provider: {
          request: ({ method }) => Promise.resolve(method === 'eth_chainId' ? '0x66eee' : null),
        },
        account,
        builder,
        maxFeeRate: '0.05%',
        isTestnet: true,
      })
    ).rejects.toThrow('did not return a signature');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([[undefined], [null], [42], [''], ['arbitrum']])(
    'fails closed without signing when the wallet reports chain id %j',
    async (chainId) => {
      const fetchMock = vi.spyOn(globalThis, 'fetch');
      const request = vi.fn(async (args: { method: string; params?: unknown[] }) =>
        args.method === 'eth_chainId' ? chainId : `0x${'aa'.repeat(65)}`
      );
      await expect(
        signAndApproveHyperliquidBuilderFee({
          provider: { request },
          account,
          builder,
          maxFeeRate: '0.05%',
          isTestnet: true,
        })
      ).rejects.toThrow(/did not report its network/);
      expect(request.mock.calls.some(([req]) => req.method === 'eth_signTypedData_v4')).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it('re-reads the chain after a switch and refuses to sign when it did not change', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const request = vi.fn(async (args: { method: string; params?: unknown[] }) => {
      if (args.method === 'eth_chainId') return '0x1';
      if (args.method === 'wallet_switchEthereumChain') return null;
      return `0x${'aa'.repeat(65)}`;
    });
    await expect(
      signAndApproveHyperliquidBuilderFee({
        provider: { request },
        account,
        builder,
        maxFeeRate: '0.05%',
        isTestnet: true,
      })
    ).rejects.toThrow(/Arbitrum Sepolia/);
    expect(request.mock.calls.filter(([req]) => req.method === 'eth_chainId')).toHaveLength(2);
    expect(request.mock.calls.some(([req]) => req.method === 'eth_signTypedData_v4')).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('describeHyperliquidSigningError', () => {
  it('names the chain 1337 refusal instead of passing on raw wallet text', () => {
    const refusal = new Error('Provided chainId "1337" must match the active chainId "1"');
    expect(describeHyperliquidSigningError(refusal)).toMatch(/refused the Hyperliquid order/);
    expect(describeHyperliquidSigningError(refusal)).toMatch(/Stackr extension/);
  });

  it('reports a user rejection from a plain wallet error object', () => {
    expect(describeHyperliquidSigningError({ code: 4001, message: 'User denied' })).toBe(
      'You rejected the signature in your wallet.'
    );
  });

  it('passes other messages through and falls back when there is none', () => {
    expect(describeHyperliquidSigningError(new Error('Network down'))).toBe('Network down');
    expect(describeHyperliquidSigningError(undefined)).toBe('Signing or submission failed.');
  });
});

describe('resolveInjectedEvmProvider', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'ethereum');
    Reflect.deleteProperty(window, 'stackr');
  });

  it('prefers the Stackr provider and ignores values that are not providers', () => {
    const injected = { request: vi.fn() };
    const stackr = { request: vi.fn() };
    Reflect.set(window, 'ethereum', injected);
    expect(resolveInjectedEvmProvider()).toBe(injected);
    Reflect.set(window, 'stackr', { ethereum: stackr });
    expect(resolveInjectedEvmProvider()).toBe(stackr);
    Reflect.set(window, 'stackr', { ethereum: 'not a provider' });
    Reflect.set(window, 'ethereum', { request: 'nope' });
    expect(resolveInjectedEvmProvider()).toBeNull();
  });
});
