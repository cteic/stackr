import { describe, expect, it, vi } from 'vitest';
import { deserializeClarityHex, serializeClarityArg, type ClarityArg } from './clarity.js';
import { fetchZestV2Position, parseZestV2VaultPosition } from './zest-v2.js';

const address = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
const account = { kind: 'standard-principal', address } as const;

const uint = (value: bigint): ClarityArg => ({ kind: 'uint', value });
const list = (...values: ClarityArg[]): ClarityArg => ({ kind: 'list', values });
const tuple = (data: Record<string, ClarityArg>): ClarityArg => ({ kind: 'tuple', data });
const collateral = (aid: bigint, amount: bigint) => tuple({ aid: uint(aid), amount: uint(amount) });
const debt = (aid: bigint, scaled: bigint) => tuple({ aid: uint(aid), scaled: uint(scaled) });

function wireResponse(value: ClarityArg, ok = true) {
  return `0x${ok ? '07' : '08'}${serializeClarityArg(value).slice(2)}`;
}

function vault(overrides: Record<string, ClarityArg> = {}) {
  return wireResponse(tuple({ account, collateral: list(), debt: list(), ...overrides }));
}

function simulate(result: string) {
  return vi.fn<typeof fetch>().mockResolvedValue(Response.json({ okay: true, result }));
}

// Captured from Hiro's v0-market-vault.get-position with the official strategy
// principal at Stacks height 9641818, Bitcoin burn height 978606, index block ID
// 86d8965e2f3621924b85085216dcb9629819c4797bd6ba0630a01c1a49f115a7.
// Public protocol-owned example: collateral aid 13 and scaled debt aid 2.
const strategyAccount = {
  kind: 'contract-principal',
  contractId: 'SP1A27KFY4XERQCCRCARCYD1CC5N7M6688BSYADJ7.zv-ops-stbtc-0',
} as const;
const pinnedStrategyPosition =
  '0x070c00000007076163636f756e7406165423cdfe275d8bb19862b0cf342c616a7a18c8420e7a762d6f70732d73746274632d300a636f6c6c61746572616c0b000000010c0000000203616964010000000000000000000000000000000d06616d6f756e7401000000000000000000000005320de00f04646562740b000000010c00000002036169640100000000000000000000000000000002067363616c656401000000000000000000000003ce18fc6202696401000000000000000000000000000004ad116c6173742d626f72726f772d626c6f636b01000000000000000000000000008b6c630b6c6173742d757064617465010000000000000000000000006b0fb712046d61736b0100000000000000040000000000002000';

describe('fetchZestV2Position', () => {
  it('queries the current mainnet vault read-only and detects collateral and debt', async () => {
    const fetchFn = simulate(
      vault({ collateral: list(collateral(2n, 123n)), debt: list(debt(6n, 456n)) }),
    );
    await expect(fetchZestV2Position(address, { fetchFn })).resolves.toEqual({
      address,
      collateralAssetCount: 1,
      debtAssetCount: 1,
    });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(
      'https://api.hiro.so/v2/contracts/call-read/SP1A27KFY4XERQCCRCARCYD1CC5N7M6688BSYADJ7/v0-market-vault/get-position',
    );
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      sender: address,
      arguments: [serializeClarityArg(account), `0x01${'ff'.repeat(16)}`],
    });
  });

  it('recognises a known active official strategy position without assigning a risk', () => {
    expect(
      parseZestV2VaultPosition(deserializeClarityHex(pinnedStrategyPosition), strategyAccount),
    ).toEqual({ address: strategyAccount.contractId, collateralAssetCount: 1, debtAssetCount: 1 });
  });

  it('detects active collateral without inventing debt', async () => {
    const fetchFn = simulate(vault({ collateral: list(collateral(2n, 123n)) }));
    await expect(fetchZestV2Position(address, { fetchFn })).resolves.toMatchObject({
      collateralAssetCount: 1,
      debtAssetCount: 0,
    });
  });

  it('accepts empty tracked positions and exact untracked vault error as no position', async () => {
    for (const result of [vault(), wireResponse(uint(600006n), false)]) {
      await expect(fetchZestV2Position(address, { fetchFn: simulate(result) })).resolves.toBeNull();
    }
  });

  it('never treats the helper error or an unrelated vault error as no position', async () => {
    for (const code of [900003n, 600005n]) {
      const fetchFn = simulate(wireResponse(uint(code), false));
      await expect(fetchZestV2Position(address, { fetchFn })).rejects.toThrow();
    }
  });

  it('rejects malformed or mismatched position responses', async () => {
    for (const result of [
      vault({ debt: list(collateral(6n, 456n)) }),
      vault({ debt: list(debt(6n, 1n), debt(6n, 2n)) }),
      vault({ collateral: uint(0n) }),
      vault({ account: uint(0n) }),
    ]) {
      await expect(fetchZestV2Position(address, { fetchFn: simulate(result) })).rejects.toThrow(
        /Zest V2/,
      );
    }
  });

  it('keeps transport and Clarity runtime errors out of empty state', async () => {
    const failures = [
      new Response('', { status: 429 }),
      Response.json({ okay: false, cause: 'execution failed' }),
    ];
    for (const response of failures) {
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(response);
      await expect(fetchZestV2Position(address, { fetchFn })).rejects.toThrow(/Hiro call-read/);
    }
  });
});
