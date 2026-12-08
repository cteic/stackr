/**
 * Results the real decoder returned for three of the examples, decoded at
 * nowUnix 1765000000 with @cteic/btc-hrt 0.1.0. Tests derive edge cases from
 * these, so every fixture starts from a shape the decoder really produces.
 */
import type { InvoiceResult, TransactionResult } from '@cteic/btc-hrt';

export const COFFEE: InvoiceResult = {
  kind: 'invoice',
  headline: 'Pay 250,000 sats to 03e715...d9ad for "1 cup coffee". Expired 1 Jun 2017.',
  invoice: {
    network: 'mainnet',
    description: '1 cup coffee',
    payment_hash: '0001020304050607080900010203040506070809000102030405060708090102',
    payee: '03e7156ae33b0a208d0744199163177e909e80176e55d97a2f221ede0f934dd9ad',
    created_at: '2017-06-01T10:57:38Z',
    expiry_seconds: 60,
    min_final_cltv_delta: 24,
    amount_msat: '250000000',
    expires_at: '2017-06-01T10:58:38Z',
    expired: true,
    route_hints: 0,
    blinded_paths: 0,
    features: [
      {
        bit: 8,
        name: 'tlv-onion',
        required: true,
      },
      {
        name: 'payment-addr',
        required: true,
        bit: 14,
      },
    ],
  },
};

export const TESTNET: InvoiceResult = {
  invoice: {
    network: 'testnet',
    payment_hash: '0001020304050607080900010203040506070809000102030405060708090102',
    payee: '03e7156ae33b0a208d0744199163177e909e80176e55d97a2f221ede0f934dd9ad',
    expiry_seconds: 3600,
    fallback_address: 'mk2QpYatsKicvFVuTAQLBryyccRXMUaGHP',
    route_hints: 0,
    blinded_paths: 0,
    amount_msat: '2000000000',
    description_hash: '3925b6f67e2c340036ed12093dd44e0368df1b6ea26c53dbe4811f58fd5db8c1',
    created_at: '2017-06-01T10:57:38Z',
    expires_at: '2017-06-01T11:57:38Z',
    expired: true,
    min_final_cltv_delta: 24,
    features: [
      {
        bit: 8,
        name: 'tlv-onion',
        required: true,
      },
      {
        bit: 14,
        name: 'payment-addr',
        required: true,
      },
    ],
  },
  kind: 'invoice',
  headline:
    'Pay 2,000,000 testnet sats to 03e715...d9ad, with the description given only as a hash. Expired 1 Jun 2017.',
};

export const SEGWIT: TransactionResult = {
  kind: 'transaction',
  headline: 'Moves 9.999966 BTC from 1 input to 2 outputs. Segwit, locktime at block 1,170.',
  transaction: {
    network: 'mainnet',
    locktime_meaning:
      'block 1,170 (it can be mined from block 1,171 on; whether the chain has reached that height needs the current block height, which a raw transaction does not include)',
    locktime_status: 'height',
    total_out_sats: '999996600',
    wtxid: '680f483b2bf6c5dcbf111e69e885ba248a41a5e92070cfb0afec3cfc49a9fabb',
    coinbase: false,
    weight: 677,
    txid: 'ef48d9d0f595052e0f8cdcf825f7a5e50b6a388a81f206f3f4846e5ecd7a0c23',
    version: 1,
    locktime: 1170,
    stripped_bytes: 142,
    signals_rbf: false,
    inputs: [
      {
        outpoint: '77541aeb3c4dac9260b68f74f44c973081a9d4cb2ebe8038b2d70faa201b6bdb:1',
        sequence: 4294967294,
        signals_rbf: false,
        witness_items: 2,
        coinbase: false,
      },
    ],
    outputs: [
      {
        value_sats: '199996600',
        script_hex: '76a914a457b684d7f0d539a46a45bbc043f35b59d0d96388ac',
        script_type: 'P2PKH (legacy)',
        address: '1Fyxts6r24DpEieygQiNnWxUdb18ANa5p7',
      },
      {
        value_sats: '800000000',
        script_hex: '76a914fd270b1ee6abcaea97fea7ad0402e8bd8ad6d77c88ac',
        script_type: 'P2PKH (legacy)',
        address: '1Q5YjKVj5yQWHBBsyEBamkfph3cA6G9KK8',
      },
    ],
    segwit: true,
    size_bytes: 251,
    vsize: 170,
  },
};
