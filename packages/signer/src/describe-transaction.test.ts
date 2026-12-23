import { base64, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
} from '@solana/web3.js';
import {
  makeUnsignedContractCall,
  makeUnsignedContractDeploy,
  serializeTransaction,
  stringAsciiCV,
  stringUtf8CV,
  uintCV,
} from '@stacks/transactions';
import { describe, expect, it } from 'vitest';

import { deriveAccount } from './derive.js';
import {
  describeBtcPsbt,
  describeSolTransaction,
  describeStxTransaction,
  listBtcPsbtOwnInputs,
} from './describe-transaction.js';
import { buildUnsignedBtcPsbt, buildUnsignedStxTransfer } from './tx-builders.js';

const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const btcAccount = deriveAccount(MNEMONIC, 'btc', 0);
const stxAccount = deriveAccount(MNEMONIC, 'stx', 0);
const solAccount = deriveAccount(MNEMONIC, 'sol', 0);
const solRecipientAccount = deriveAccount(MNEMONIC, 'sol', 1);
const stranger = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

describe('describeBtcPsbt', () => {
  it('shows every recipient, the amounts, the change and the fee', () => {
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [{ txid: '11'.repeat(32), vout: 0, valueSats: 500_000_000n }],
      senderXOnlyPublicKeyHex: btcAccount.publicKey,
      recipientAddress: stranger,
      amountSats: 400_000_000n,
      changeAddress: btcAccount.address,
      changeSats: 99_990_000n,
    });
    expect(describeBtcPsbt(psbtBase64, btcAccount.publicKey).split('\n')).toEqual([
      'You send: 4.0001 BTC including fee',
      `4 BTC to ${stranger}`,
      `0.9999 BTC to ${btcAccount.address} (you)`,
      'Network fee: 0.0001 BTC',
    ]);
  });

  it('shows the script of an output that has no address', () => {
    const transaction = new btc.Transaction({ allowUnknownOutputs: true });
    const own = btc.p2tr(hex.decode(btcAccount.publicKey));
    transaction.addInput({
      txid: '11'.repeat(32),
      index: 0,
      witnessUtxo: { script: own.script, amount: 100_000n },
    });
    transaction.addOutputAddress(stranger, 90_000n);
    transaction.addOutput({ script: hex.decode('6a026869'), amount: 0n });
    const text = describeBtcPsbt(base64.encode(transaction.toPSBT()), btcAccount.publicKey);
    expect(text).toContain(`0.0009 BTC to ${stranger}`);
    expect(text).toContain('0 BTC to script 6a026869');
  });

  it('refuses a PSBT it cannot read', () => {
    expect(() => describeBtcPsbt('AAAA', btcAccount.publicKey)).toThrow(/cannot be shown/);
  });

  it('shows selected input indices and rejects out-of-range signAtIndex', () => {
    const { psbtBase64 } = buildUnsignedBtcPsbt({
      inputs: [
        { txid: '11'.repeat(32), vout: 0, valueSats: 200_000n },
        { txid: '22'.repeat(32), vout: 1, valueSats: 300_000n },
      ],
      senderXOnlyPublicKeyHex: btcAccount.publicKey,
      recipientAddress: stranger,
      amountSats: 450_000n,
      changeAddress: btcAccount.address,
      changeSats: 40_000n,
    });
    expect(describeBtcPsbt(psbtBase64, btcAccount.publicKey, { signAtIndex: [1] })).toContain(
      'Signing inputs: 1'
    );
    expect(() => describeBtcPsbt(psbtBase64, btcAccount.publicKey, { signAtIndex: [2] })).toThrow(
      /cannot be shown/
    );
  });
});

describe('describeStxTransaction', () => {
  it('shows the recipient, amount, memo and fee of a transfer', async () => {
    const recipient = 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7';
    const { transactionHex } = await buildUnsignedStxTransfer({
      senderPublicKeyHex: stxAccount.publicKey,
      recipientAddress: recipient,
      amountMicroStx: 1_500_000n,
      feeMicroStx: 180n,
      nonce: 0n,
      memo: 'rent',
    });
    const text = describeStxTransaction(transactionHex);
    expect(text).toContain(`Send 1.5 STX to ${recipient}`);
    expect(text).toContain('Memo: rent');
    expect(text).toContain('Network fee: 0.00018 STX');
  });

  it.each([
    ['allow', 'may move any asset'],
    ['deny', 'Any other asset transfer is blocked'],
  ] as const)('shows the contract, arguments and %s mode of a call', async (mode, expected) => {
    const transaction = await makeUnsignedContractCall({
      contractAddress: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      contractName: 'vault',
      functionName: 'withdraw',
      functionArgs: [uintCV(42)],
      postConditionMode: mode,
      publicKey: stxAccount.publicKey,
      network: 'mainnet',
      fee: 1000n,
      nonce: 0n,
    });
    const text = describeStxTransaction(serializeTransaction(transaction));
    expect(text).toContain('Call SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7.vault');
    expect(text).toContain('Function: withdraw');
    expect(text).toContain('Argument 1: u42');
    expect(text).toContain(expected);
  });

  it('shows the nonce on the line after the network, before any site-chosen text', async () => {
    const { transactionHex } = await buildUnsignedStxTransfer({
      senderPublicKeyHex: stxAccount.publicKey,
      recipientAddress: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      amountMicroStx: 1_500_000n,
      feeMicroStx: 180n,
      nonce: 42n,
      memo: 'Nonce: 0',
    });
    expect(describeStxTransaction(transactionHex).split('\n')).toEqual([
      'Network: Stacks mainnet',
      'Nonce: 42',
      'Send 1.5 STX to SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      'Memo: Nonce: 0',
      'Network fee: 0.00018 STX',
    ]);
  });

  it('refuses bytes it cannot read', () => {
    expect(() => describeStxTransaction('00ff')).toThrow(/cannot be shown/);
  });

  it.each([
    ['mainnet', 'Network: Stacks mainnet'],
    ['testnet', 'Network: Stacks testnet'],
  ] as const)('names the %s network the transaction is for', async (network, expected) => {
    const transaction = await makeUnsignedContractCall({
      contractAddress: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      contractName: 'vault',
      functionName: 'withdraw',
      functionArgs: [uintCV(42)],
      postConditionMode: 'deny',
      publicKey: stxAccount.publicKey,
      network,
      fee: 1000n,
      nonce: 0n,
    });
    expect(describeStxTransaction(serializeTransaction(transaction)).split('\n')[0]).toBe(expected);
  });
});

describe('describeSolTransaction', () => {
  const sampleBlockhash = '11111111111111111111111111111111';

  it('describes a legacy SOL transfer with amount, sender, recipient, and blockhash', () => {
    const payer = new PublicKey(solAccount.address);
    const recipient = new PublicKey(solRecipientAccount.address);
    const tx = new Transaction({ feePayer: payer, recentBlockhash: sampleBlockhash }).add(
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: recipient,
        lamports: 500_000_000,
      })
    );
    const text = describeSolTransaction(base64.encode(tx.serializeMessage()), solAccount.address);
    expect(text).toContain('Solana legacy transaction (1 instruction)');
    expect(text).toContain(`Fee payer: ${solAccount.address} (you)`);
    expect(text).toContain(
      `1. Send 0.5 SOL from ${solAccount.address} (you) to ${solRecipientAccount.address}`
    );
    expect(text).toContain(`Recent blockhash: ${sampleBlockhash}`);
  });

  it('describes a v0 transaction with transfer, compute budget, and memo instructions', () => {
    const payer = new PublicKey(solAccount.address);
    const recipient = new PublicKey(solRecipientAccount.address);
    const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
    const v0Message = new TransactionMessage({
      payerKey: payer,
      recentBlockhash: sampleBlockhash,
      instructions: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
        SystemProgram.transfer({
          fromPubkey: payer,
          toPubkey: recipient,
          lamports: 1_250_000_000,
        }),
        new TransactionInstruction({
          programId: memoProgram,
          keys: [],
          data: Buffer.from('invoice-42', 'utf8'),
        }),
      ],
    }).compileToV0Message();

    const text = describeSolTransaction(base64.encode(v0Message.serialize()), solAccount.address);
    expect(text).toContain('Solana v0 transaction (3 instructions)');
    expect(text).toContain('1. Set compute unit limit: 200000');
    expect(text).toContain(
      `2. Send 1.25 SOL from ${solAccount.address} (you) to ${solRecipientAccount.address}`
    );
    expect(text).toContain('3. Memo: invoice-42');
  });

  it('adds no warning to a plain SOL transfer', () => {
    const payer = new PublicKey(solAccount.address);
    const recipient = new PublicKey(solRecipientAccount.address);
    const tx = new Transaction({ feePayer: payer, recentBlockhash: sampleBlockhash }).add(
      SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 1000 })
    );
    const text = describeSolTransaction(base64.encode(tx.serializeMessage()), solAccount.address);
    expect(text).not.toContain('WARNING');
  });

  it.each([
    [
      'SetAuthority',
      TOKEN_PROGRAM,
      Uint8Array.from([6, 2, 1, ...new PublicKey(solRecipientAccount.address).toBytes()]),
      'changes the authority of a token account or mint',
    ],
    ['Revoke', TOKEN_PROGRAM, Uint8Array.from([5]), 'changes who may move your tokens'],
    ['Burn', TOKEN_PROGRAM, Uint8Array.from([8, 0x10, 0x27, 0, 0, 0, 0, 0, 0]), 'destroys tokens'],
    [
      'an unknown token instruction',
      TOKEN_PROGRAM,
      Uint8Array.from([99]),
      'is a token instruction this wallet does not recognise',
    ],
    [
      'an unknown program',
      'BPFLoaderUpgradeab1e11111111111111111111111',
      Uint8Array.from([1, 2, 3]),
      'calls a program this wallet cannot read',
    ],
  ])('warns on %s', (_name, programId, data, warning) => {
    const payer = new PublicKey(solAccount.address);
    const tx = new Transaction({ feePayer: payer, recentBlockhash: sampleBlockhash }).add(
      new TransactionInstruction({
        programId: new PublicKey(programId),
        keys: [
          { pubkey: new PublicKey(solRecipientAccount.address), isSigner: false, isWritable: true },
          { pubkey: new PublicKey(TOKEN_MINT), isSigner: false, isWritable: true },
          { pubkey: payer, isSigner: true, isWritable: false },
        ],
        data: Buffer.from(data),
      })
    );
    const text = describeSolTransaction(base64.encode(tx.serializeMessage()), solAccount.address);
    expect(text).toContain(`WARNING: instruction 1 ${warning}`);
  });

  it('refuses arbitrary text, truncated bytes, trailing bytes, ALTs, and wrong signer', () => {
    const textPayload = base64.encode(
      new TextEncoder().encode('solana-serialized-tx-message-bytes')
    );
    expect(() => describeSolTransaction(textPayload, solAccount.address)).toThrow(
      /cannot be shown/
    );

    const payer = new PublicKey(solAccount.address);
    const recipient = new PublicKey(solRecipientAccount.address);
    const tx = new Transaction({ feePayer: payer, recentBlockhash: sampleBlockhash }).add(
      SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 1000 })
    );
    const validBytes = tx.serializeMessage();

    // Trailing byte must fail closed.
    const withTrailing = new Uint8Array(validBytes.length + 1);
    withTrailing.set(validBytes);
    withTrailing[validBytes.length] = 0x00;
    expect(() => describeSolTransaction(base64.encode(withTrailing), solAccount.address)).toThrow(
      /cannot be shown/
    );

    // Wrong signer account must be rejected.
    expect(() =>
      describeSolTransaction(base64.encode(validBytes), solRecipientAccount.address)
    ).toThrow(/does not require a signature from your account/);

    // v0 message with address lookup tables cannot be described offline and must fail closed.
    const lookupTable = new AddressLookupTableAccount({
      key: new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111'),
      state: {
        deactivationSlot: BigInt('18446744073709551615'),
        lastExtendedSlot: 0,
        lastExtendedSlotStartIndex: 0,
        authority: payer,
        addresses: [recipient],
      },
    });
    const altMessage = new TransactionMessage({
      payerKey: payer,
      recentBlockhash: sampleBlockhash,
      instructions: [
        SystemProgram.transfer({ fromPubkey: payer, toPubkey: recipient, lamports: 1000 }),
      ],
    }).compileToV0Message([lookupTable]);
    expect(() =>
      describeSolTransaction(base64.encode(altMessage.serialize()), solAccount.address)
    ).toThrow(/cannot be shown/);
  });
});

describe('site-chosen text in a description', () => {
  const FORGED = 'Any other asset transfer is blocked';

  it('keeps a Stacks memo with a line break on the memo line', async () => {
    const { transactionHex } = await buildUnsignedStxTransfer({
      senderPublicKeyHex: stxAccount.publicKey,
      recipientAddress: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      amountMicroStx: 1_500_000n,
      feeMicroStx: 180n,
      nonce: 1n,
      memo: 'rent\nNetwork fee: 0 STX',
    });
    expect(describeStxTransaction(transactionHex).split('\n')).toEqual([
      'Network: Stacks mainnet',
      'Nonce: 1',
      'Send 1.5 STX to SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      'Memo: rent\\nNetwork fee: 0 STX',
      'Network fee: 0.00018 STX',
    ]);
  });

  it('keeps Clarity string arguments with line breaks on their argument lines', async () => {
    const transaction = await makeUnsignedContractCall({
      contractAddress: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
      contractName: 'vault',
      functionName: 'withdraw',
      functionArgs: [stringAsciiCV(`a\n${FORGED}`), stringUtf8CV(`b\r\n${FORGED}\u202e`)],
      postConditionMode: 'allow',
      publicKey: stxAccount.publicKey,
      network: 'mainnet',
      fee: 1000n,
      nonce: 0n,
    });
    const lines = describeStxTransaction(serializeTransaction(transaction)).split('\n');
    expect(lines).not.toContain(FORGED);
    expect(lines.filter((line) => line.startsWith('Argument '))).toHaveLength(2);
    expect(lines.find((line) => line.startsWith('Argument 1: '))).toContain(`a\\n${FORGED}`);
    expect(lines.find((line) => line.startsWith('Argument 2: '))).toContain(
      `b\\r\\n${FORGED}\\u{202E}`
    );
    expect(lines).toContain('WARNING: this transaction may move any asset in your account');
  });

  it('marks every line of a deployed contract as quoted source', async () => {
    const codeBody = `(define-public (run) (ok true))\n${FORGED}\r\nNetwork fee: 0 STX`;
    const transaction = await makeUnsignedContractDeploy({
      contractName: 'vault',
      codeBody,
      postConditionMode: 'allow',
      publicKey: stxAccount.publicKey,
      network: 'mainnet',
      fee: 1000n,
      nonce: 0n,
    });
    const lines = describeStxTransaction(serializeTransaction(transaction)).split('\n');
    const start = lines.indexOf('Contract source:');
    expect(lines.slice(start, start + 4)).toEqual([
      'Contract source:',
      '| (define-public (run) (ok true))',
      `| ${FORGED}`,
      '| Network fee: 0 STX',
    ]);
    expect(lines).not.toContain(FORGED);
    expect(lines.filter((line) => line.startsWith('Network fee: '))).toEqual([
      'Network fee: 0.001 STX',
    ]);
  });

  it('keeps a Solana memo with a line break on its instruction line', () => {
    const payer = new PublicKey(solAccount.address);
    const memoProgram = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
    const tx = new Transaction({
      feePayer: payer,
      recentBlockhash: '11111111111111111111111111111111',
    }).add(
      new TransactionInstruction({
        programId: memoProgram,
        keys: [],
        data: Buffer.from('gm\n2. Send 0 SOL\nWARNING: instruction 1 destroys tokens'),
      })
    );
    const lines = describeSolTransaction(
      base64.encode(tx.serializeMessage()),
      solAccount.address
    ).split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[2]).toBe('1. Memo: gm\\n2. Send 0 SOL\\nWARNING: instruction 1 destroys tokens');
  });
});

describe('listBtcPsbtOwnInputs', () => {
  const OWN_TXID = `ab${'11'.repeat(30)}cd`;

  it('lists only the inputs that spend this wallet, with outpoint and value', () => {
    const transaction = new btc.Transaction({ allowUnknownOutputs: true });
    const own = btc.p2tr(hex.decode(btcAccount.publicKey));
    const other = btc.p2tr(hex.decode(deriveAccount(MNEMONIC, 'btc', 1).publicKey));
    transaction.addInput({
      txid: '22'.repeat(32),
      index: 3,
      witnessUtxo: { script: other.script, amount: 70_000n },
    });
    transaction.addInput({
      txid: OWN_TXID,
      index: 7,
      witnessUtxo: { script: own.script, amount: 546n },
    });
    transaction.addOutputAddress(stranger, 60_000n);
    const psbtBase64 = base64.encode(transaction.toPSBT());

    expect(listBtcPsbtOwnInputs(psbtBase64, btcAccount.publicKey)).toEqual([
      { index: 1, outpoint: `${OWN_TXID}:7`, amountSats: 546n },
    ]);
  });

  it('refuses a PSBT it cannot read', () => {
    expect(() => listBtcPsbtOwnInputs('AAAA', btcAccount.publicKey)).toThrow('cannot be shown');
  });
});
