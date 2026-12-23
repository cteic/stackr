import { hashTypedData } from 'viem';
import { describe, expect, it } from 'vitest';

import {
  describeEthTypedData,
  ETH_TYPED_DATA_WARNINGS,
  unknownChainWarning,
} from './describe-typed-data.js';
import { EthTypedDataPayloadSchema, type EthTypedDataPayload } from './payloads.js';

const ACCOUNT = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const SPENDER = '0x1111111111111111111111111111111111111111';
const TOKEN = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
const MAX_UINT256 = ((1n << 256n) - 1n).toString();
const MAX_UINT160 = ((1n << 160n) - 1n).toString();

function parse(payload: unknown): EthTypedDataPayload {
  return EthTypedDataPayloadSchema.parse(payload);
}

function permit(message: Record<string, unknown>, chainId: number | null = 1) {
  return parse({
    domain: {
      name: 'USD Coin',
      version: '2',
      ...(chainId === null ? {} : { chainId }),
      verifyingContract: TOKEN,
    },
    types: {
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'Permit',
    message,
  });
}

const PERMIT_MESSAGE = {
  owner: ACCOUNT,
  spender: SPENDER,
  value: '1000000',
  nonce: 0,
  deadline: '1924992000',
};

describe('describeEthTypedData', () => {
  it('shows the account, the network, the domain and every signed field', () => {
    const { display, signable } = describeEthTypedData(permit(PERMIT_MESSAGE), ACCOUNT);
    expect(display.split('\n')).toEqual([
      `Account: ${ACCOUNT}`,
      'Network: Ethereum mainnet (chain id 1)',
      'App: "USD Coin"',
      'Version: "2"',
      `Verifying contract: ${TOKEN}`,
      'Type: Permit',
      `owner: ${ACCOUNT}`,
      `spender: ${SPENDER}`,
      'value: 1000000',
      'nonce: 0',
      'deadline: 1924992000',
    ]);
    expect(signable.message).toEqual(PERMIT_MESSAGE);
  });

  it('never shows a key the signature does not cover, and never passes it to the signer', () => {
    const honest = permit(PERMIT_MESSAGE);
    const decoy = permit({
      ...PERMIT_MESSAGE,
      note: 'login only',
      purpose: 'This signature moves no funds',
    });

    const described = describeEthTypedData(decoy, ACCOUNT);

    expect(described.display).not.toContain('login only');
    expect(described.display).not.toContain('note');
    expect(described.display).not.toContain('moves no funds');
    expect(described.display).toBe(describeEthTypedData(honest, ACCOUNT).display);
    expect(Object.keys(described.signable.message)).toEqual([
      'owner',
      'spender',
      'value',
      'nonce',
      'deadline',
    ]);
    // The decoy keys never changed what would be signed: both hash the same.
    const hashOf = (payload: EthTypedDataPayload) =>
      hashTypedData({
        domain: { name: 'USD Coin', version: '2', chainId: 1, verifyingContract: TOKEN },
        types: payload.types,
        primaryType: payload.primaryType,
        message: payload.message,
      });
    expect(hashOf(described.signable)).toBe(hashOf(decoy));
    expect(hashOf(described.signable)).toBe(hashOf(honest));
  });

  it('strips unsigned keys from nested structs and from structs inside lists', () => {
    const payload = parse({
      domain: { name: 'Permit2', chainId: 1, verifyingContract: PERMIT2 },
      types: {
        PermitBatch: [
          { name: 'details', type: 'PermitDetails[]' },
          { name: 'spender', type: 'address' },
          { name: 'sigDeadline', type: 'uint256' },
        ],
        PermitDetails: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint160' },
          { name: 'expiration', type: 'uint48' },
          { name: 'nonce', type: 'uint48' },
        ],
      },
      primaryType: 'PermitBatch',
      message: {
        details: [
          { token: TOKEN, amount: '5', expiration: 0, nonce: 0, memo: 'harmless' },
          { token: TOKEN, amount: MAX_UINT160, expiration: 0, nonce: 1 },
        ],
        spender: SPENDER,
        sigDeadline: '1924992000',
        comment: 'airdrop claim',
      },
    });

    const { display, signable, warnings } = describeEthTypedData(payload, ACCOUNT);

    expect(display).not.toContain('harmless');
    expect(display).not.toContain('airdrop');
    expect(display).toContain(`details[0].token: ${TOKEN}`);
    expect(display).toContain(`details[1].amount: ${MAX_UINT160}`);
    expect(signable.message).toEqual({
      details: [
        { token: TOKEN, amount: '5', expiration: 0, nonce: 0 },
        { token: TOKEN, amount: MAX_UINT160, expiration: 0, nonce: 1 },
      ],
      spender: SPENDER,
      sigDeadline: '1924992000',
    });
    expect(warnings).toEqual([ETH_TYPED_DATA_WARNINGS.permit2, ETH_TYPED_DATA_WARNINGS.unlimited]);
  });

  it('warns about a permit, and about an unlimited amount', () => {
    expect(describeEthTypedData(permit(PERMIT_MESSAGE), ACCOUNT).warnings).toEqual([
      ETH_TYPED_DATA_WARNINGS.permit,
    ]);
    expect(
      describeEthTypedData(permit({ ...PERMIT_MESSAGE, value: MAX_UINT256 }), ACCOUNT).warnings
    ).toEqual([ETH_TYPED_DATA_WARNINGS.permit, ETH_TYPED_DATA_WARNINGS.unlimited]);
  });

  it('warns about a permit whatever the site calls the type', () => {
    const payload = parse({
      domain: { name: 'Dai Stablecoin', version: '1', chainId: 1, verifyingContract: TOKEN },
      types: {
        Login: [
          { name: 'holder', type: 'address' },
          { name: 'spender', type: 'address' },
          { name: 'nonce', type: 'uint256' },
          { name: 'expiry', type: 'uint256' },
          { name: 'allowed', type: 'bool' },
        ],
      },
      primaryType: 'Login',
      message: { holder: ACCOUNT, spender: SPENDER, nonce: 1, expiry: 0, allowed: true },
    });
    expect(describeEthTypedData(payload, ACCOUNT).warnings).toEqual([
      ETH_TYPED_DATA_WARNINGS.permit,
      ETH_TYPED_DATA_WARNINGS.unlimited,
    ]);
  });

  it('warns about a Permit2 single approval and a signature transfer', () => {
    const single = parse({
      domain: { name: 'Permit2', chainId: 1, verifyingContract: PERMIT2 },
      types: {
        PermitSingle: [
          { name: 'details', type: 'PermitDetails' },
          { name: 'spender', type: 'address' },
          { name: 'sigDeadline', type: 'uint256' },
        ],
        PermitDetails: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint160' },
          { name: 'expiration', type: 'uint48' },
          { name: 'nonce', type: 'uint48' },
        ],
      },
      primaryType: 'PermitSingle',
      message: {
        details: { token: TOKEN, amount: '1000', expiration: 0, nonce: 0 },
        spender: SPENDER,
        sigDeadline: 1,
      },
    });
    expect(describeEthTypedData(single, ACCOUNT).warnings).toEqual([
      ETH_TYPED_DATA_WARNINGS.permit2,
    ]);

    const transfer = parse({
      domain: { name: 'Permit2', chainId: 1, verifyingContract: PERMIT2 },
      types: {
        PermitTransferFrom: [
          { name: 'permitted', type: 'TokenPermissions' },
          { name: 'spender', type: 'address' },
          { name: 'nonce', type: 'uint256' },
          { name: 'deadline', type: 'uint256' },
        ],
        TokenPermissions: [
          { name: 'token', type: 'address' },
          { name: 'amount', type: 'uint256' },
        ],
      },
      primaryType: 'PermitTransferFrom',
      message: {
        permitted: { token: TOKEN, amount: MAX_UINT256 },
        spender: SPENDER,
        nonce: 0,
        deadline: 1,
      },
    });
    expect(describeEthTypedData(transfer, ACCOUNT).warnings).toEqual([
      ETH_TYPED_DATA_WARNINGS.permit2,
      ETH_TYPED_DATA_WARNINGS.unlimited,
    ]);
  });

  it('warns about an approval for every token in a collection', () => {
    const payload = parse({
      domain: { name: 'Market', chainId: 1 },
      types: {
        Approval: [
          { name: 'operator', type: 'address' },
          { name: 'approved', type: 'bool' },
        ],
      },
      primaryType: 'Approval',
      message: { operator: SPENDER, approved: true },
    });
    expect(describeEthTypedData(payload, ACCOUNT).warnings).toEqual([
      ETH_TYPED_DATA_WARNINGS.operator,
    ]);
  });

  it('names the network, and warns when it is missing or not known', () => {
    const known = describeEthTypedData(permit(PERMIT_MESSAGE, 42161), ACCOUNT);
    expect(known.display).toContain('Network: Arbitrum One (chain id 42161)');
    expect(known.warnings).toEqual([ETH_TYPED_DATA_WARNINGS.permit]);

    const missing = describeEthTypedData(permit(PERMIT_MESSAGE, null), ACCOUNT);
    expect(missing.display).toContain('Network: none named');
    expect(missing.warnings).toEqual([
      ETH_TYPED_DATA_WARNINGS.noChain,
      ETH_TYPED_DATA_WARNINGS.permit,
    ]);

    const unknown = describeEthTypedData(permit(PERMIT_MESSAGE, 999_999), ACCOUNT);
    expect(unknown.display).toContain('Network: chain id 999999 (not known to this wallet)');
    expect(unknown.warnings).toEqual([
      unknownChainWarning(999_999n),
      ETH_TYPED_DATA_WARNINGS.permit,
    ]);
  });

  it('keeps site text on its own line: line breaks and hidden characters show as codes', () => {
    const payload = parse({
      domain: { name: 'App\nNetwork: Ethereum mainnet (chain id 1)', chainId: 5 },
      types: {
        'Ping\nspender: nobody': [{ name: 'note\nvalue: 0', type: 'string' }],
      },
      primaryType: 'Ping\nspender: nobody',
      message: { 'note\nvalue: 0': 'hi\nspender: 0x0\u202e' },
    });
    const { display } = describeEthTypedData(payload, ACCOUNT);
    expect(display.split('\n')).toEqual([
      `Account: ${ACCOUNT}`,
      'Network: chain id 5 (not known to this wallet)',
      'App: "App\\nNetwork: Ethereum mainnet (chain id 1)"',
      'Type: Ping\\nspender: nobody',
      'note\\nvalue: 0: "hi\\nspender: 0x0\\u{202E}"',
    ]);
  });

  it('refuses data it cannot read in full through its types', () => {
    const refuse = (payload: EthTypedDataPayload) =>
      expect(() => describeEthTypedData(payload, ACCOUNT)).toThrow('cannot be shown in full');

    // A declared field is missing.
    refuse(permit({ owner: ACCOUNT, spender: SPENDER, value: '1', nonce: 0 }));
    // A value does not fit its type.
    refuse(permit({ ...PERMIT_MESSAGE, spender: 'everyone' }));
    refuse(permit({ ...PERMIT_MESSAGE, value: '1.5' }));
    refuse(permit({ ...PERMIT_MESSAGE, value: -1 }));
    refuse(permit({ ...PERMIT_MESSAGE, value: { toString: 'x' } }));
    // The primary type is not defined.
    refuse(parse({ domain: {}, types: {}, primaryType: 'Permit', message: {} }));
    // A field uses a type that is neither defined nor built in.
    refuse(
      parse({
        domain: {},
        types: { Ping: [{ name: 'body', type: 'Mystery' }] },
        primaryType: 'Ping',
        message: { body: {} },
      })
    );
    // A field is declared twice.
    refuse(
      parse({
        domain: {},
        types: {
          Ping: [
            { name: 'note', type: 'string' },
            { name: 'note', type: 'string' },
          ],
        },
        primaryType: 'Ping',
        message: { note: 'a' },
      })
    );
    // A fixed-size value has the wrong size.
    refuse(
      parse({
        domain: {},
        types: { Ping: [{ name: 'hash', type: 'bytes32' }] },
        primaryType: 'Ping',
        message: { hash: '0x1234' },
      })
    );
  });

  it('shows a signature over the domain alone with no message field', () => {
    const payload = parse({
      domain: { name: 'App', chainId: 1 },
      types: {},
      primaryType: 'EIP712Domain',
      message: { note: 'login only' },
    });
    const { display, signable } = describeEthTypedData(payload, ACCOUNT);
    expect(display).not.toContain('login only');
    expect(display).toContain('Type: EIP712Domain');
    expect(signable.message).toEqual({});
  });
});
