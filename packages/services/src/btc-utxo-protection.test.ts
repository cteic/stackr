import { describe, expect, it, vi } from 'vitest';

import type { BtcUtxo } from './btc-send.js';
import {
  BtcAssetVerificationError,
  classifyBtcUtxos,
  createOrdUtxoAssetIndexer,
  createProxyUtxoAssetIndexer,
  createXverseUtxoAssetIndexer,
  formatOutpoint,
  isCoinFullyUnprotected,
  makeRuneAssetId,
  selectProtectedCoinTransferUtxos,
  selectVerifiedBtcUtxos,
  unconfiguredUtxoAssetIndexer,
  type BtcCoinAsset,
  type UtxoIndexResult,
} from './btc-utxo-protection.js';

const ADDR = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const TX_A = 'a'.repeat(64);
const TX_B = 'b'.repeat(64);
const TX_C = 'c'.repeat(64);

function utxo(txid: string, vout: number, valueSats: bigint, confirmed = true): BtcUtxo {
  return { txid, vout, valueSats, confirmed };
}

describe('BtcUtxoAssetIndexer adapters', () => {
  it('paginates Xverse v2 UTXO pages and extracts inscriptions and runes', async () => {
    const page1Items = Array.from({ length: 25 }, (_, i) => ({
      txid: i === 0 ? TX_A : `${i.toString(16).padStart(64, '0')}`,
      vout: i,
      inscriptions: i === 0 ? [{ id: `${TX_A}i0`, number: 42 }] : [],
      runes:
        i === 0
          ? [{ runeId: '840000:3', spacedRune: 'DOG•GO•TO•THE•MOON', amount: '1000', symbol: '🐕' }]
          : [],
    }));
    const page2Items = [
      {
        txid: TX_B,
        vout: 1,
        inscriptions: [{ id: `${TX_B}i0`, number: 99 }],
        runes: [],
      },
    ];

    const fetchImpl = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const offset = Number(url.searchParams.get('offset') ?? '0');
      if (offset === 0) {
        return Response.json({ items: page1Items, total: 26, limit: 25, offset: 0 });
      }
      if (offset === 25) {
        return Response.json({ items: page2Items, total: 26, limit: 25, offset: 25 });
      }
      return Response.json({ items: [], total: 26, limit: 25, offset });
    });

    const indexer = createXverseUtxoAssetIndexer({
      apiKey: 'test-key',
      pageSize: 25,
      fetchImpl,
    });
    const result = await indexer.fetchAddressUtxoAssets(ADDR);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.status).toBe('verified');
    if (result.status !== 'verified') throw new Error('expected verified');
    expect(result.coversUnconfirmed).toBe(false);
    expect(result.byOutpoint.get(formatOutpoint(TX_A, 0))).toHaveLength(2);
    expect(result.byOutpoint.get(formatOutpoint(TX_B, 1))).toHaveLength(1);
  });

  it('returns unconfigured when Xverse key is missing and failed on HTTP error', async () => {
    const unconfigured = createXverseUtxoAssetIndexer({ apiKey: '' });
    expect((await unconfigured.fetchAddressUtxoAssets(ADDR)).status).toBe('unconfigured');

    const failing = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response('oops', { status: 502 })),
    });
    expect((await failing.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');
  });

  it('parses self-hosted ord /outputs JSON and fails closed if any output is not yet indexed', async () => {
    const okIndexer = createOrdUtxoAssetIndexer({
      baseUrl: 'http://microserver.local:8080',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json([
          {
            outpoint: `${TX_A}:0`,
            indexed: true,
            inscriptions: [`${TX_A}i0`],
            runes: { 'UNCOMMON•GOODS': { amount: 5, symbol: '⧉' } },
          },
          { outpoint: `${TX_B}:0`, indexed: true, inscriptions: [], runes: {} },
        ])
      ),
    });

    const ok = await okIndexer.fetchAddressUtxoAssets(ADDR);
    expect(ok.status).toBe('verified');
    if (ok.status !== 'verified') throw new Error('expected verified');
    expect(ok.byOutpoint.get(`${TX_A}:0`)?.map((a) => a.kind)).toEqual(['inscription', 'rune']);
    expect(ok.byOutpoint.get(`${TX_B}:0`)).toEqual([]);

    const syncingIndexer = createOrdUtxoAssetIndexer({
      baseUrl: 'http://microserver.local:8080',
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          Response.json([{ outpoint: `${TX_A}:0`, indexed: false, inscriptions: [], runes: {} }])
        ),
    });
    expect((await syncingIndexer.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');
  });

  it('rejects incomplete Xverse rows, nameless runes, short pages before total, and duplicates', async () => {
    // Missing runes field -> fail closed instead of treating unknown as empty.
    const missingRunes = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          items: [{ txid: TX_A, vout: 0, inscriptions: [] }],
          total: 1,
        })
      ),
    });
    expect((await missingRunes.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');

    // Nameless rune row -> fail closed so approval keys cannot collide.
    const namelessRune = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          items: [{ txid: TX_A, vout: 0, inscriptions: [], runes: [{ amount: '10' }] }],
          total: 1,
        })
      ),
    });
    expect((await namelessRune.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');

    // Short page with higher total must keep fetching until total is covered.
    const shortPageFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          items: [{ txid: TX_A, vout: 0, inscriptions: [], runes: [] }],
          total: 2,
          limit: 1,
          offset: 0,
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          items: [{ txid: TX_B, vout: 0, inscriptions: [{ id: `${TX_B}i0` }], runes: [] }],
          total: 2,
          limit: 1,
          offset: 1,
        })
      );
    const shortPageIndexer = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      pageSize: 50,
      fetchImpl: shortPageFetch,
    });
    const shortPageResult = await shortPageIndexer.fetchAddressUtxoAssets(ADDR);
    expect(shortPageFetch).toHaveBeenCalledTimes(2);
    expect(shortPageResult.status).toBe('verified');
    if (shortPageResult.status !== 'verified') throw new Error('expected verified');
    expect(shortPageResult.byOutpoint.get(`${TX_B}:0`)).toHaveLength(1);

    // Pagination ending early with empty page before total -> fail closed.
    const prematureEnd = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ items: [], total: 2, limit: 25, offset: 0 })),
    });
    expect((await prematureEnd.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');

    // Duplicate outpoint across rows -> fail closed.
    const duplicateXverse = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          items: [
            { txid: TX_A, vout: 0, inscriptions: [{ id: `${TX_A}i0` }], runes: [] },
            { txid: TX_A, vout: 0, inscriptions: [], runes: [] },
          ],
          total: 2,
        })
      ),
    });
    expect((await duplicateXverse.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');

    // Network throw and missing total stop condition.
    const networkFail = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new Error('dns down')),
    });
    expect((await networkFail.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');

    const noTotalIndexer = createXverseUtxoAssetIndexer({
      apiKey: 'k',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          items: [
            {
              txid: TX_A,
              vout: 0,
              inscriptions: [],
              runes: [{ runeName: 'SATOSHI', amount: 42 }],
            },
          ],
        })
      ),
    });
    const noTotalRes = await noTotalIndexer.fetchAddressUtxoAssets(ADDR);
    expect(noTotalRes.status).toBe('verified');
  });

  it('rejects ord outputs missing rune/inscription indexes, duplicates, and network/HTTP errors', async () => {
    expect(
      (await createOrdUtxoAssetIndexer({ baseUrl: '' }).fetchAddressUtxoAssets(ADDR)).status
    ).toBe('unconfigured');

    // Missing runes (ord started without --index-runes) -> fail closed.
    const noRuneIndex = createOrdUtxoAssetIndexer({
      baseUrl: 'http://microserver.local:8080',
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          Response.json([{ outpoint: `${TX_A}:0`, indexed: true, inscriptions: [], runes: null }])
        ),
    });
    expect((await noRuneIndex.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');

    // Duplicate outpoint in ord response -> fail closed.
    const dupOrd = createOrdUtxoAssetIndexer({
      baseUrl: 'http://microserver.local:8080',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json([
          { outpoint: `${TX_A}:0`, indexed: true, inscriptions: [`${TX_A}i0`], runes: {} },
          { outpoint: `${TX_A}:0`, indexed: true, inscriptions: [], runes: {} },
        ])
      ),
    });
    expect((await dupOrd.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');

    // Network failure and HTTP 500.
    expect(
      (
        await createOrdUtxoAssetIndexer({
          baseUrl: 'http://microserver.local:8080',
          fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')),
        }).fetchAddressUtxoAssets(ADDR)
      ).status
    ).toBe('failed');
    expect(
      (
        await createOrdUtxoAssetIndexer({
          baseUrl: 'http://microserver.local:8080',
          fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response('err', { status: 500 })),
        }).fetchAddressUtxoAssets(ADDR)
      ).status
    ).toBe('failed');
  });

  it('handles proxy errors, malformed payloads, and duplicate outpoints fail-closed', async () => {
    expect(
      (
        await createProxyUtxoAssetIndexer({
          fetchImpl: vi.fn<typeof fetch>().mockRejectedValue(new Error('network down')),
        }).fetchAddressUtxoAssets(ADDR)
      ).status
    ).toBe('failed');

    expect(
      (
        await createProxyUtxoAssetIndexer({
          fetchImpl: vi
            .fn<typeof fetch>()
            .mockResolvedValue(Response.json({ error: 'upstream 503' }, { status: 503 })),
        }).fetchAddressUtxoAssets(ADDR)
      ).status
    ).toBe('failed');

    expect(
      (
        await createProxyUtxoAssetIndexer({
          fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(new Response('err', { status: 502 })),
        }).fetchAddressUtxoAssets(ADDR)
      ).status
    ).toBe('failed');

    expect(
      (
        await createProxyUtxoAssetIndexer({
          fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(Response.json({ invalid: true })),
        }).fetchAddressUtxoAssets(ADDR)
      ).status
    ).toBe('failed');

    const dupProxy = createProxyUtxoAssetIndexer({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          provider: 'ord',
          coversUnconfirmed: false,
          items: [
            {
              outpoint: `${TX_A}:0`,
              assets: [{ kind: 'inscription', id: 'i1', label: 'Ins #1' }],
            },
            { outpoint: `${TX_A}:0`, assets: [] },
          ],
        })
      ),
    });
    expect((await dupProxy.fetchAddressUtxoAssets(ADDR)).status).toBe('failed');
  });

  it('maps proxy 503 configured=false to unconfigured and 200 to verified', async () => {
    const unconfiguredProxy = createProxyUtxoAssetIndexer({
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json({ error: 'no key', configured: false }, { status: 503 })),
    });
    expect((await unconfiguredProxy.fetchAddressUtxoAssets(ADDR)).status).toBe('unconfigured');

    const okProxy = createProxyUtxoAssetIndexer({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          provider: 'ord',
          coversUnconfirmed: false,
          items: [
            { outpoint: `${TX_A}:0`, assets: [{ kind: 'inscription', id: 'i1', label: 'Ins #1' }] },
          ],
        })
      ),
    });
    const res = await okProxy.fetchAddressUtxoAssets(ADDR);
    expect(res.status).toBe('verified');
    if (res.status !== 'verified') throw new Error('expected verified');
    expect(res.byOutpoint.get(`${TX_A}:0`)).toHaveLength(1);
  });

  it('fails closed when an indexer stalls past its response deadline', async () => {
    const stalled = createOrdUtxoAssetIndexer({
      baseUrl: 'http://microserver.local:8080',
      timeoutMs: 25,
      fetchImpl: vi.fn<typeof fetch>(async (_url, init) => {
        await new Promise<void>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        });
        return Response.json([]);
      }),
    });
    const res = await stalled.fetchAddressUtxoAssets(ADDR);
    expect(res.status).toBe('failed');
  });

  it('unconfiguredUtxoAssetIndexer always returns unconfigured after validating address', async () => {
    expect((await unconfiguredUtxoAssetIndexer.fetchAddressUtxoAssets(ADDR)).status).toBe(
      'unconfigured'
    );
    await expect(unconfiguredUtxoAssetIndexer.fetchAddressUtxoAssets('bad')).rejects.toThrow();
  });
});

describe('classifyBtcUtxos and per-asset unprotect rule', () => {
  it('never treats unknown as empty when the indexer failed or is unconfigured', () => {
    const coins = [utxo(TX_A, 0, 100_000n), utxo(TX_B, 0, 200_000n)];
    const failed = classifyBtcUtxos({
      utxos: coins,
      indexResult: { status: 'failed', reason: 'timeout' },
    });
    expect(failed.cardinal).toEqual([]);
    expect(failed.spendable).toEqual([]);
    expect(failed.protected).toHaveLength(2);
    expect(failed.protected[0]?.canMoveSafely).toBe(false);
    expect(failed.protected[0]?.reasons[0]).toMatch(/timeout/);

    const unconfigured = classifyBtcUtxos({
      utxos: coins,
      indexResult: { status: 'unconfigured', reason: 'no indexer' },
    });
    expect(unconfigured.verificationStatus).toBe('unconfigured');
    expect(unconfigured.cardinal).toEqual([]);
    expect(unconfigured.spendable).toEqual([]);
    expect(unconfigured.protected).toHaveLength(2);
  });

  it('holds back unconfirmed coins when the indexer only covers confirmed UTXOs', () => {
    const confirmedClean = utxo(TX_A, 0, 100_000n, true);
    const unconfirmed = utxo(TX_B, 0, 100_000n, false);
    const indexResult: UtxoIndexResult = {
      status: 'verified',
      provider: 'xverse',
      coversUnconfirmed: false,
      byOutpoint: new Map([[formatOutpoint(TX_A, 0), []]]),
    };

    const classified = classifyBtcUtxos({ utxos: [confirmedClean, unconfirmed], indexResult });
    expect(classified.spendable).toEqual([confirmedClean]);
    expect(classified.protected).toHaveLength(1);
    expect(classified.protected[0]?.outpoint).toBe(formatOutpoint(TX_B, 0));
    expect(classified.protected[0]?.reasons[0]).toMatch(/Unconfirmed/i);
  });

  it('keeps a coin protected until EVERY inscription and rune on it is unprotected', () => {
    const outpoint = formatOutpoint(TX_A, 0);
    const ins1: BtcCoinAsset = { kind: 'inscription', id: 'ins-1', label: 'Inscription #1' };
    const rune1: BtcCoinAsset = {
      kind: 'rune',
      id: makeRuneAssetId('840000:3', outpoint),
      label: 'Rune DOG (1000)',
    };
    const coin = utxo(TX_A, 0, 50_000n);
    const indexResult: UtxoIndexResult = {
      status: 'verified',
      provider: 'xverse',
      coversUnconfirmed: false,
      byOutpoint: new Map([[outpoint, [ins1, rune1]]]),
    };

    expect(isCoinFullyUnprotected([ins1, rune1], new Set(['ins-1']))).toBe(false);
    expect(isCoinFullyUnprotected([ins1, rune1], new Set(['ins-1', rune1.id]))).toBe(true);

    // Only 1 of 2 assets unprotected -> coin MUST remain held back!
    const partial = classifyBtcUtxos({
      utxos: [coin],
      indexResult,
      unprotectedAssetIds: new Set(['ins-1']),
    });
    expect(partial.spendable).toEqual([]);
    expect(partial.protected).toHaveLength(1);
    expect(partial.protected[0]?.remainingProtectedAssets).toEqual([rune1]);

    // Both assets unprotected -> coin becomes spendable for plain BTC, but NOT cardinal for protected transfers!
    const full = classifyBtcUtxos({
      utxos: [coin],
      indexResult,
      unprotectedAssetIds: new Set(['ins-1', rune1.id]),
    });
    expect(full.spendable).toEqual([coin]);
    expect(full.cardinal).toEqual([]);
    expect(full.protected).toEqual([]);
  });

  it('holds back confirmed outputs missing from the asset index until the indexer catches up', () => {
    const indexedClean = utxo(TX_A, 0, 100_000n, true);
    const laggingConfirmed = utxo(TX_B, 0, 200_000n, true);
    const indexResult: UtxoIndexResult = {
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([[formatOutpoint(TX_A, 0), []]]),
    };

    const classified = classifyBtcUtxos({ utxos: [indexedClean, laggingConfirmed], indexResult });
    expect(classified.cardinal).toEqual([indexedClean]);
    expect(classified.spendable).toEqual([indexedClean]);
    expect(classified.protected).toHaveLength(1);
    expect(classified.protected[0]?.outpoint).toBe(formatOutpoint(TX_B, 0));
    expect(classified.protected[0]?.canMoveSafely).toBe(false);
    expect(classified.protected[0]?.reasons[0]).toMatch(/not yet reported/i);
  });
});

describe('selectVerifiedBtcUtxos and selectProtectedCoinTransferUtxos', () => {
  it('stops plain BTC sends with BtcAssetVerificationError when verification failed or is unconfigured', () => {
    expect(() =>
      selectVerifiedBtcUtxos({
        utxos: [utxo(TX_A, 0, 500_000n)],
        indexResult: { status: 'unconfigured', reason: 'no key' },
        amountSats: 50_000n,
        feeRateSatPerVbyte: 5,
      })
    ).toThrow(BtcAssetVerificationError);

    expect(() =>
      selectVerifiedBtcUtxos({
        utxos: [utxo(TX_A, 0, 500_000n)],
        indexResult: { status: 'failed', reason: 'upstream 502' },
        amountSats: 50_000n,
        feeRateSatPerVbyte: 5,
      })
    ).toThrow(BtcAssetVerificationError);
  });

  it('spends only verified cardinal coins and protects inscribed coins even when larger than 10,000 sats', () => {
    const inscribedLarge = utxo(TX_A, 0, 500_000n);
    const cleanCardinal = utxo(TX_B, 0, 100_000n);
    const indexResult: UtxoIndexResult = {
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([
        [
          formatOutpoint(TX_A, 0),
          [{ kind: 'inscription', id: 'big-ins', label: 'Inscription #7' }],
        ],
        [formatOutpoint(TX_B, 0), []],
      ]),
    };

    const selection = selectVerifiedBtcUtxos({
      utxos: [inscribedLarge, cleanCardinal],
      indexResult,
      amountSats: 50_000n,
      feeRateSatPerVbyte: 5,
    });
    expect(selection.inputs).toEqual([cleanCardinal]);

    // Asking for more than the clean coin fails and reports the held-back protected coin.
    expect(() =>
      selectVerifiedBtcUtxos({
        utxos: [inscribedLarge, cleanCardinal],
        indexResult,
        amountSats: 200_000n,
        feeRateSatPerVbyte: 5,
      })
    ).toThrow(/500,000 sats across 1 protected coin/);
  });

  it('moves one protected coin as Input 0 -> Output 0 with exact value while paying fee from separate cardinal coins', () => {
    const protectedCoin = utxo(TX_A, 0, 546n);
    const feeCoin = utxo(TX_B, 0, 50_000n);
    const extraClean = utxo(TX_C, 0, 10_000n);

    const plan = selectProtectedCoinTransferUtxos({
      protectedCoin,
      cardinalUtxos: [protectedCoin, extraClean, feeCoin],
      feeRateSatPerVbyte: 10,
    });

    expect(plan.inputs).toEqual([protectedCoin, feeCoin]);
    expect(plan.feeInputs).toEqual([feeCoin]);
    expect(plan.recipientAmountSats).toBe(546n);
    expect(plan.feeSats).toBeGreaterThan(0n);
    expect(plan.changeSats).toBe(50_000n - plan.feeSats);
  });

  it('refuses a protected coin transfer when no separate cardinal coin can cover the fee', () => {
    const protectedCoin = utxo(TX_A, 0, 10_000n);
    expect(() =>
      selectProtectedCoinTransferUtxos({
        protectedCoin,
        cardinalUtxos: [protectedCoin],
        feeRateSatPerVbyte: 10,
      })
    ).toThrow(/Insufficient verified cardinal BTC/);
  });

  it('validates amount, fee rate, dust change folding, and exact no-change paths', () => {
    const cleanA = utxo(TX_A, 0, 5_000n);
    const cleanB = utxo(TX_B, 0, 10_000n);
    const indexResult: UtxoIndexResult = {
      status: 'verified',
      provider: 'ord',
      coversUnconfirmed: false,
      byOutpoint: new Map([
        [formatOutpoint(TX_A, 0), []],
        [formatOutpoint(TX_B, 0), []],
      ]),
    };

    expect(() =>
      selectVerifiedBtcUtxos({
        utxos: [cleanA],
        indexResult,
        amountSats: 0n,
        feeRateSatPerVbyte: 5,
      })
    ).toThrow(/positive/);
    expect(() =>
      selectVerifiedBtcUtxos({
        utxos: [cleanA],
        indexResult,
        amountSats: 1_000n,
        feeRateSatPerVbyte: 0,
      })
    ).toThrow(/fee rate/);

    // Sub-dust change folded into fee on 2-output check.
    const folded = selectVerifiedBtcUtxos({
      utxos: [cleanA, cleanB],
      indexResult,
      amountSats: 8_800n,
      feeRateSatPerVbyte: 5,
    });
    expect(folded.changeSats).toBe(0n);

    // Exact 1-output fit when 2-output fee would exceed input.
    const exactNoChange = selectVerifiedBtcUtxos({
      utxos: [cleanA],
      indexResult,
      amountSats: 4_400n,
      feeRateSatPerVbyte: 5,
    });
    expect(exactNoChange.changeSats).toBe(0n);

    // Insufficient balance with zero protected coins.
    expect(() =>
      selectVerifiedBtcUtxos({
        utxos: [cleanA],
        indexResult,
        amountSats: 50_000n,
        feeRateSatPerVbyte: 5,
      })
    ).toThrow('Insufficient BTC balance');

    // Protected coin validation & exact fee folding.
    expect(() =>
      selectProtectedCoinTransferUtxos({
        protectedCoin: utxo(TX_A, 0, 100n),
        cardinalUtxos: [cleanB],
        feeRateSatPerVbyte: 5,
      })
    ).toThrow(/dust/);
    expect(() =>
      selectProtectedCoinTransferUtxos({
        protectedCoin: utxo(TX_A, 0, 1_000n),
        cardinalUtxos: [cleanB],
        feeRateSatPerVbyte: -1,
      })
    ).toThrow(/fee rate/);

    // Fee coin with dust change folded into fee.
    const dustFeePlan = selectProtectedCoinTransferUtxos({
      protectedCoin: utxo(TX_C, 0, 546n),
      cardinalUtxos: [utxo(TX_A, 0, 1_200n)],
      feeRateSatPerVbyte: 5,
    });
    expect(dustFeePlan.changeSats).toBe(0n);
    expect(dustFeePlan.feeSats).toBe(1_200n);

    // Fee coin that fits 1-output transfer only.
    const tightFeePlan = selectProtectedCoinTransferUtxos({
      protectedCoin: utxo(TX_C, 0, 546n),
      cardinalUtxos: [utxo(TX_A, 0, 900n)],
      feeRateSatPerVbyte: 5,
    });
    expect(tightFeePlan.changeSats).toBe(0n);
    expect(tightFeePlan.feeSats).toBe(900n);
  });
});
