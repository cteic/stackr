import { verifyTypedData } from 'viem';
import { describe, expect, it } from 'vitest';

import { signEthTypedData } from './chains/eth.js';
import { isSignerError, signerErrorCodes } from './errors.js';
import { EthTypedDataPayloadSchema, type EthTypedDataPayload } from './payloads.js';
import { createSigner, type SecureStorage } from './signer.js';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

function isHex(value: string): value is `0x${string}` {
  return value.startsWith('0x');
}

function memoryStorage(): SecureStorage {
  const store = new Map<string, string>();
  return {
    get: (key) => Promise.resolve(store.get(key) ?? null),
    set: (key, value) => {
      store.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
  };
}

async function initializedSigner() {
  const signer = createSigner(memoryStorage());
  await signer.initialize(TEST_MNEMONIC);
  return signer;
}

const HYPERLIQUID_AGENT_PAYLOAD = {
  domain: {
    name: 'Exchange',
    version: '1',
    chainId: 1337,
    verifyingContract: '0x0000000000000000000000000000000000000000',
  },
  types: {
    Agent: [
      { name: 'source', type: 'string' },
      { name: 'connectionId', type: 'bytes32' },
    ],
  },
  primaryType: 'Agent',
  message: {
    source: 'a',
    connectionId: '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
  },
} as const satisfies EthTypedDataPayload;

describe('signTypedData — EIP-712 verification', () => {
  it('signs a Hyperliquid L1 phantom-agent payload deterministically and verifies with viem', async () => {
    const signer = await initializedSigner();
    const account = await signer.getAccount('eth', 0);
    expect(account.address).toBe('0x9858EfFD232B4033E47d90003D41EC34EcaEda94');

    const first = await signer.signTypedData('eth', 0, HYPERLIQUID_AGENT_PAYLOAD);
    const second = await signer.signTypedData('eth', 0, HYPERLIQUID_AGENT_PAYLOAD);

    expect(first.signature).toBe(second.signature);
    expect(first.publicKey).toBe(account.publicKey);
    if (!isHex(account.address) || !isHex(first.signature)) {
      throw new Error('expected 0x-prefixed address and signature');
    }

    const valid = await verifyTypedData({
      address: account.address,
      domain: HYPERLIQUID_AGENT_PAYLOAD.domain,
      types: HYPERLIQUID_AGENT_PAYLOAD.types,
      primaryType: HYPERLIQUID_AGENT_PAYLOAD.primaryType,
      message: HYPERLIQUID_AGENT_PAYLOAD.message,
      signature: first.signature,
    });
    expect(valid).toBe(true);
  });

  it('signs for distinct account indexes independently', async () => {
    const signer = await initializedSigner();
    const account0 = await signer.getAccount('eth', 0);
    const account1 = await signer.getAccount('eth', 1);

    const sig0 = await signer.signTypedData('eth', 0, HYPERLIQUID_AGENT_PAYLOAD);
    const sig1 = await signer.signTypedData('eth', 1, HYPERLIQUID_AGENT_PAYLOAD);

    expect(sig0.signature).not.toBe(sig1.signature);
    expect(sig1.publicKey).toBe(account1.publicKey);

    if (!isHex(account0.address) || !isHex(account1.address) || !isHex(sig1.signature)) {
      throw new Error('expected 0x-prefixed address and signature');
    }

    expect(
      await verifyTypedData({
        address: account1.address,
        domain: HYPERLIQUID_AGENT_PAYLOAD.domain,
        types: HYPERLIQUID_AGENT_PAYLOAD.types,
        primaryType: HYPERLIQUID_AGENT_PAYLOAD.primaryType,
        message: HYPERLIQUID_AGENT_PAYLOAD.message,
        signature: sig1.signature,
      })
    ).toBe(true);
    expect(
      await verifyTypedData({
        address: account0.address,
        domain: HYPERLIQUID_AGENT_PAYLOAD.domain,
        types: HYPERLIQUID_AGENT_PAYLOAD.types,
        primaryType: HYPERLIQUID_AGENT_PAYLOAD.primaryType,
        message: HYPERLIQUID_AGENT_PAYLOAD.message,
        signature: sig1.signature,
      })
    ).toBe(false);
  });

  it('signs a standard ERC-2612 Permit payload that includes EIP712Domain in types', async () => {
    const signer = await initializedSigner();
    const account = await signer.getAccount('eth', 0);
    if (!isHex(account.address)) {
      throw new Error('expected 0x-prefixed address');
    }

    const domain = {
      name: 'USD Coin',
      version: '2',
      chainId: 1,
      verifyingContract: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    } as const;
    const permitTypes = {
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    } as const;
    const message = {
      owner: account.address,
      spender: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      value: 1_000_000n,
      nonce: 0n,
      deadline: 1_900_000_000n,
    } as const;

    const withDomainType: EthTypedDataPayload = {
      domain,
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        Permit: [...permitTypes.Permit],
      },
      primaryType: 'Permit',
      message,
    };

    const withoutDomainType: EthTypedDataPayload = {
      domain,
      types: { Permit: [...permitTypes.Permit] },
      primaryType: 'Permit',
      message,
    };

    const resultWith = await signer.signTypedData('eth', 0, withDomainType);
    const resultWithout = await signer.signTypedData('eth', 0, withoutDomainType);

    expect(resultWith.signature).toBe(resultWithout.signature);
    if (!isHex(resultWith.signature)) {
      throw new Error('expected 0x-prefixed signature');
    }

    const valid = await verifyTypedData({
      address: account.address,
      domain,
      types: permitTypes,
      primaryType: 'Permit',
      message,
      signature: resultWith.signature,
    });
    expect(valid).toBe(true);
  });

  it('supports bigint chainId, optional bytes32 salt, and namespaced struct names', async () => {
    const signer = await initializedSigner();
    const account = await signer.getAccount('eth', 0);

    const domain = {
      name: 'HyperliquidSignTransaction',
      version: '1',
      chainId: 42161n,
      verifyingContract: '0x0000000000000000000000000000000000000000',
      salt: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    } as const;
    const types = {
      'HyperliquidTransaction:ApproveAgent': [
        { name: 'hyperliquidChain', type: 'string' },
        { name: 'agentAddress', type: 'address' },
        { name: 'agentName', type: 'string' },
        { name: 'nonce', type: 'uint64' },
      ],
    } as const;
    const message = {
      hyperliquidChain: 'Mainnet',
      agentAddress: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
      agentName: 'stackr',
      nonce: 1700000000000n,
    } as const;

    const { signature } = await signer.signTypedData('eth', 0, {
      domain,
      types: {
        'HyperliquidTransaction:ApproveAgent': [...types['HyperliquidTransaction:ApproveAgent']],
      },
      primaryType: 'HyperliquidTransaction:ApproveAgent',
      message,
    });

    if (!isHex(account.address) || !isHex(signature)) {
      throw new Error('expected 0x-prefixed address and signature');
    }

    expect(
      await verifyTypedData({
        address: account.address,
        domain,
        types,
        primaryType: 'HyperliquidTransaction:ApproveAgent',
        message,
        signature,
      })
    ).toBe(true);
  });
});

describe('signTypedData — validation and fail-closed guards', () => {
  it('rejects uninitialized and wiped signers with not_initialized', async () => {
    const signer = createSigner(memoryStorage());
    await expect(signer.signTypedData('eth', 0, HYPERLIQUID_AGENT_PAYLOAD)).rejects.toMatchObject({
      code: signerErrorCodes.notInitialized,
    });

    await signer.initialize(TEST_MNEMONIC);
    await signer.wipe();
    await expect(signer.signTypedData('eth', 0, HYPERLIQUID_AGENT_PAYLOAD)).rejects.toMatchObject({
      code: signerErrorCodes.notInitialized,
    });
  });

  it('rejects negative and non-integer account indexes', async () => {
    const signer = await initializedSigner();
    await expect(signer.signTypedData('eth', -1, HYPERLIQUID_AGENT_PAYLOAD)).rejects.toMatchObject({
      code: signerErrorCodes.invalidAccountIndex,
    });
    await expect(signer.signTypedData('eth', 1.5, HYPERLIQUID_AGENT_PAYLOAD)).rejects.toMatchObject(
      {
        code: signerErrorCodes.invalidAccountIndex,
      }
    );
  });

  it('rejects non-eth chains at runtime', async () => {
    const signer = await initializedSigner();
    await expect(
      signer.signTypedData('sol' as never, 0, HYPERLIQUID_AGENT_PAYLOAD)
    ).rejects.toMatchObject({
      code: signerErrorCodes.unsupportedChain,
    });
  });

  it('rejects malformed domain fields with invalid_payload without leaking values', async () => {
    const signer = await initializedSigner();
    const secret = '0xnot-a-valid-secret-contract';

    const malformedPayloads: unknown[] = [
      { ...HYPERLIQUID_AGENT_PAYLOAD, domain: { verifyingContract: secret } },
      { ...HYPERLIQUID_AGENT_PAYLOAD, domain: { salt: '0x1234' } },
      { ...HYPERLIQUID_AGENT_PAYLOAD, domain: { chainId: -1 } },
      { ...HYPERLIQUID_AGENT_PAYLOAD, domain: { chainId: 1.5 } },
      { ...HYPERLIQUID_AGENT_PAYLOAD, domain: { chainId: Number.MAX_SAFE_INTEGER + 1 } },
      { ...HYPERLIQUID_AGENT_PAYLOAD, domain: { chainId: -1n } },
      { ...HYPERLIQUID_AGENT_PAYLOAD, domain: { unknownField: 'nope' } },
      { ...HYPERLIQUID_AGENT_PAYLOAD, primaryType: '' },
      { ...HYPERLIQUID_AGENT_PAYLOAD, primaryType: 'MissingType' },
      {
        ...HYPERLIQUID_AGENT_PAYLOAD,
        message: { source: 'a', connectionId: '0x1234' },
      },
      null,
    ];

    for (const bad of malformedPayloads) {
      try {
        await signer.signTypedData('eth', 0, bad as EthTypedDataPayload);
        expect.unreachable('malformed payload should have been rejected');
      } catch (error) {
        expect(isSignerError(error) && error.code === signerErrorCodes.invalidPayload).toBe(true);
        expect(error instanceof Error && error.message.includes(secret)).toBe(false);
      }
    }
  });

  it('validates verifyingContract and salt directly in signEthTypedData without leaking key bytes', async () => {
    const fakeKey = new Uint8Array(32).fill(0xab);
    const keyHex = 'ab'.repeat(32);

    for (const domain of [
      { verifyingContract: 'not-hex' },
      { salt: '0xdeadbeef' },
    ] as EthTypedDataPayload['domain'][]) {
      try {
        await signEthTypedData(fakeKey, {
          ...HYPERLIQUID_AGENT_PAYLOAD,
          domain,
        });
        expect.unreachable('malformed domain should have been rejected');
      } catch (error) {
        expect(isSignerError(error) && error.code === signerErrorCodes.invalidPayload).toBe(true);
        expect(error instanceof Error && error.message.includes(keyHex)).toBe(false);
      }
    }
  });

  it('accepts decimal and 0x-hex serialised domain.chainId strings', () => {
    const dec = EthTypedDataPayloadSchema.parse({
      ...HYPERLIQUID_AGENT_PAYLOAD,
      domain: { ...HYPERLIQUID_AGENT_PAYLOAD.domain, chainId: '1337' },
    });
    expect(dec.domain.chainId).toBe(1337);

    const hex = EthTypedDataPayloadSchema.parse({
      ...HYPERLIQUID_AGENT_PAYLOAD,
      domain: { ...HYPERLIQUID_AGENT_PAYLOAD.domain, chainId: '0x539' },
    });
    expect(hex.domain.chainId).toBe(1337);

    const huge = EthTypedDataPayloadSchema.parse({
      ...HYPERLIQUID_AGENT_PAYLOAD,
      domain: { ...HYPERLIQUID_AGENT_PAYLOAD.domain, chainId: '90071992547409930' },
    });
    expect(huge.domain.chainId).toBe(90071992547409930n);

    expect(() =>
      EthTypedDataPayloadSchema.parse({
        ...HYPERLIQUID_AGENT_PAYLOAD,
        domain: { ...HYPERLIQUID_AGENT_PAYLOAD.domain, chainId: 'not-a-chain' },
      })
    ).toThrow();
  });
});
