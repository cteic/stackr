import { base58, base64 } from '@scure/base';
import { keccak256 } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { REBROADCAST_CHECK_ACTIVITY } from './broadcast-outcome.js';
import { broadcastBtcTxOutcome, rebroadcastBtcTxOutcome } from './btc-send.js';
import { btcTxidFromRawHex } from './btc-txid.js';
import { broadcastEthTxOutcome, rebroadcastEthTxOutcome } from './eth-send.js';
import { broadcastSolTxOutcome, rebroadcastSolTxOutcome } from './sol-send.js';
import { broadcastStxTxOutcome, rebroadcastStxTxOutcome } from './stx-send.js';
import { rebroadcastSuiTxOutcome } from './sui-send.js';

// Mainnet transactions, fetched from a public indexer.
const BTC_SEGWIT_TX =
  '02000000000101d033f774f6a2195b935d35c9cb2004deb52528c18e7ca84dc4644ad5b4f051a20100000000fdffffff01685b00000000000016001479977fa35644df47043c8bb395565d5a64cfda8e0140eff3543a588f5be0075612af0cc49a23419614634a233cf7f7f0dac3fd1bf9d98bd94d2a4ffd22f80fafd0390bd069e5c3904e8a138433524e486b1c7402338500000000';
const BTC_SEGWIT_TXID = '23d0d9d2ad02eef68b0a2b79222535a8a4d02ccbb257a15e7de84c09933fee7f';
const BTC_LEGACY_TX =
  '0100000001c997a5e56e104102fa209c6a852dd90660a20b2d9c352423edce25857fcd3704000000004847304402204e45e16932b8af514961a1d3a1a25fdf3f4f7732e9d624c6c61548ab5fb8cd410220181522ec8eca07de4860a4acdd12909d831cc56cbbac4622082221a8768d1d0901ffffffff0200ca9a3b00000000434104ae1a62fe09c5f51b13905f07f06b99a2f7159b2225f374cd378d71302fa28414e7aab37397f554a7df5f142c21c1b7303b8a0626f1baded5c72a704f7e6cd84cac00286bee0000000043410411db93e1dcdb8a016b49840f8c53bc1eb68a382e97b1482ecad7b148a6909a5cb2e0eaddfb84ccf9744464f82e160bfa9b8b64f9d4c03f999b8643f656b412a3ac00000000';
const BTC_LEGACY_TXID = 'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16';

const STX_TXID_HEX = '8c3a48dc39708aedd94c04206732d4cafe2be11656bca395316130e3942c236b';

const SOL_SIGNATURE_BYTES = Uint8Array.from({ length: 64 }, (_, i) => i + 1);
const SOL_TX_BASE64 = base64.encode(Uint8Array.from([1, ...SOL_SIGNATURE_BYTES, 0x80, 1, 0, 0]));
const SOL_SIGNATURE = base58.encode(SOL_SIGNATURE_BYTES);

type Route = (url: string, body: string) => Response | undefined;

function stubRoutes(...routes: Route[]) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : '';
    for (const route of routes) {
      const res = route(url, body);
      if (res !== undefined) return res;
    }
    throw new Error(`unexpected request to ${url}`);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function rpcMethod(method: string, result: Response): Route {
  return (_url, body) => (body.includes(`"method":"${method}"`) ? result : undefined);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('btcTxidFromRawHex', () => {
  it('matches the indexer txid for segwit and legacy transactions', () => {
    expect(btcTxidFromRawHex(BTC_SEGWIT_TX)).toBe(BTC_SEGWIT_TXID);
    expect(btcTxidFromRawHex(BTC_LEGACY_TX)).toBe(BTC_LEGACY_TXID);
  });

  it('refuses bytes that are not a transaction', () => {
    expect(() => btcTxidFromRawHex('deadbeef')).toThrow();
    expect(() => btcTxidFromRawHex(BTC_SEGWIT_TX.slice(0, -2))).toThrow();
  });
});

describe('first broadcast', () => {
  it('treats a BTC "already in utxo set" reply as accepted, with the local txid', async () => {
    stubRoutes(
      () =>
        new Response('sendrawtransaction RPC error -27: Transaction outputs already in utxo set', {
          status: 400,
          statusText: 'Bad Request',
        })
    );
    await expect(broadcastBtcTxOutcome(BTC_SEGWIT_TX)).resolves.toEqual({
      status: 'accepted',
      txid: BTC_SEGWIT_TXID,
    });
  });

  it('treats a BTC "txn-already-in-mempool" reply as accepted', async () => {
    stubRoutes(() => new Response('txn-already-in-mempool', { status: 400 }));
    await expect(broadcastBtcTxOutcome(BTC_SEGWIT_TX)).resolves.toMatchObject({
      status: 'accepted',
    });
  });

  it('still rejects a BTC spent-input reply on a first send', async () => {
    stubRoutes(() => new Response('bad-txns-inputs-missingorspent', { status: 400 }));
    await expect(broadcastBtcTxOutcome(BTC_SEGWIT_TX)).resolves.toMatchObject({
      status: 'rejected',
    });
  });

  it('still rejects an ETH "nonce too low" reply on a first send', async () => {
    stubRoutes(() =>
      Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'nonce too low' } })
    );
    await expect(broadcastEthTxOutcome('0x02aa')).resolves.toMatchObject({ status: 'rejected' });
  });

  it('treats a SOL "already been processed" reply as accepted, with the signature', async () => {
    stubRoutes(() =>
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32002, message: 'This transaction has already been processed' },
      })
    );
    await expect(broadcastSolTxOutcome(SOL_TX_BASE64)).resolves.toEqual({
      status: 'accepted',
      txid: SOL_SIGNATURE,
    });
  });

  it('keeps the txid from a Stacks node refusal', async () => {
    stubRoutes(() =>
      Response.json(
        { txid: STX_TXID_HEX, error: 'transaction rejected', reason: 'BadNonce' },
        { status: 400 }
      )
    );
    await expect(broadcastStxTxOutcome('0xdeadbeef')).resolves.toMatchObject({
      status: 'rejected',
      txid: `0x${STX_TXID_HEX}`,
    });
  });
});

describe('re-broadcast never reports rejected', () => {
  it('BTC: a spent-input refusal is accepted when the indexer knows the txid', async () => {
    stubRoutes(
      (url) =>
        url.endsWith(`/tx/${BTC_SEGWIT_TXID}/status`)
          ? Response.json({ confirmed: true })
          : undefined,
      () => new Response('bad-txns-inputs-missingorspent', { status: 400 })
    );
    await expect(rebroadcastBtcTxOutcome(BTC_SEGWIT_TX)).resolves.toEqual({
      status: 'accepted',
      txid: BTC_SEGWIT_TXID,
    });
  });

  it('BTC: a spent-input refusal with an unknown txid is uncertain', async () => {
    stubRoutes(
      (url) =>
        url.endsWith('/status')
          ? new Response('Transaction not found', { status: 404 })
          : undefined,
      () => new Response('bad-txns-inputs-missingorspent', { status: 400 })
    );
    const outcome = await rebroadcastBtcTxOutcome(BTC_SEGWIT_TX);
    expect(outcome).toMatchObject({ status: 'uncertain', signed: BTC_SEGWIT_TX });
    if (outcome.status === 'uncertain') {
      expect(outcome.reason).toContain(REBROADCAST_CHECK_ACTIVITY);
    }
  });

  it('STX: a BadNonce refusal is accepted when the transaction landed', async () => {
    stubRoutes(
      (url) =>
        url.endsWith(`/extended/v1/tx/0x${STX_TXID_HEX}`)
          ? Response.json({ tx_status: 'success' })
          : undefined,
      () =>
        Response.json(
          { txid: STX_TXID_HEX, error: 'transaction rejected', reason: 'BadNonce' },
          { status: 400 }
        )
    );
    await expect(rebroadcastStxTxOutcome('0xdeadbeef')).resolves.toEqual({
      status: 'accepted',
      txid: `0x${STX_TXID_HEX}`,
    });
  });

  it('STX: a ConflictingNonceInMempool refusal for an unknown txid is uncertain', async () => {
    stubRoutes(
      (url) => (url.includes('/extended/v1/tx/') ? new Response('', { status: 404 }) : undefined),
      () =>
        Response.json(
          {
            txid: STX_TXID_HEX,
            error: 'transaction rejected',
            reason: 'ConflictingNonceInMempool',
          },
          { status: 400 }
        )
    );
    await expect(rebroadcastStxTxOutcome('0xdeadbeef')).resolves.toMatchObject({
      status: 'uncertain',
      signed: 'deadbeef',
    });
  });

  it('ETH: "nonce too low" is accepted when the node knows the hash', async () => {
    const hash = keccak256('0x02aa');
    stubRoutes(
      rpcMethod(
        'eth_getTransactionByHash',
        Response.json({ jsonrpc: '2.0', id: 1, result: { hash } })
      ),
      rpcMethod(
        'eth_sendRawTransaction',
        Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'nonce too low' } })
      )
    );
    await expect(rebroadcastEthTxOutcome('0x02aa')).resolves.toEqual({
      status: 'accepted',
      txid: hash,
    });
  });

  it('ETH: "nonce too low" with an unknown hash is uncertain', async () => {
    stubRoutes(
      rpcMethod('eth_getTransactionByHash', Response.json({ jsonrpc: '2.0', id: 1, result: null })),
      rpcMethod(
        'eth_sendRawTransaction',
        Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'nonce too low' } })
      )
    );
    await expect(rebroadcastEthTxOutcome('0x02aa')).resolves.toMatchObject({
      status: 'uncertain',
      signed: '0x02aa',
    });
  });

  it('SOL: a BlockhashNotFound refusal is accepted when the signature landed', async () => {
    stubRoutes(
      rpcMethod(
        'getSignatureStatuses',
        Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { context: { slot: 1 }, value: [{ slot: 1, err: null }] },
        })
      ),
      rpcMethod(
        'sendTransaction',
        Response.json({
          jsonrpc: '2.0',
          id: 1,
          error: {
            code: -32002,
            message: 'Transaction simulation failed',
            data: { err: 'BlockhashNotFound', logs: [] },
          },
        })
      )
    );
    await expect(rebroadcastSolTxOutcome(SOL_TX_BASE64)).resolves.toEqual({
      status: 'accepted',
      txid: SOL_SIGNATURE,
    });
  });

  it('SOL: a refusal for a signature that never landed is uncertain', async () => {
    stubRoutes(
      rpcMethod(
        'getSignatureStatuses',
        Response.json({ jsonrpc: '2.0', id: 1, result: { context: { slot: 1 }, value: [null] } })
      ),
      rpcMethod(
        'sendTransaction',
        Response.json({
          jsonrpc: '2.0',
          id: 1,
          error: { code: -32002, message: 'Blockhash not found' },
        })
      )
    );
    await expect(rebroadcastSolTxOutcome(SOL_TX_BASE64)).resolves.toMatchObject({
      status: 'uncertain',
      signed: SOL_TX_BASE64,
    });
  });

  it('SUI: a refused repeat is uncertain', async () => {
    stubRoutes(() =>
      Response.json({
        data: null,
        errors: [
          {
            message: 'Object version unavailable for consumption',
            extensions: { code: 'BAD_USER_INPUT' },
          },
        ],
      })
    );
    const signed = { txBytesBase64: 'AAAA', signatureBase64: 'AAAA' };
    await expect(rebroadcastSuiTxOutcome(signed)).resolves.toMatchObject({
      status: 'uncertain',
      signed,
    });
  });
});
