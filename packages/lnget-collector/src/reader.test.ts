import { afterEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLngetReader } from './reader.js';

const disposals: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposals.reverse()) dispose();
  disposals.length = 0;
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'stackr-lnget-test-'));
  const path = join(dir, 'events.db');
  const writer = new DatabaseSync(path);
  writer.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE events (id INTEGER PRIMARY KEY, url TEXT, payment_hash TEXT, amount_sat INTEGER, fee_sat INTEGER, status TEXT, status_code INTEGER, created_at TEXT, scheme TEXT, error_message TEXT, preimage TEXT)',
  );
  disposals.push(() => {
    writer.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function insert(id: number, status = 'success', http = 200, amount = '100') {
    writer
      .prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        id,
        'https://user:password@api.example.com/private?key=secret-query',
        'a'.repeat(63) + (id % 10),
        BigInt(amount),
        1,
        status,
        http,
        '2026-12-02 20:19:55.745554 +0000 UTC',
        'l402',
        'secret-error',
        'secret-preimage',
      );
  }
  return { path, writer, insert };
}

function readerFor(path: string) {
  const reader = openLngetReader(path, 'regtest');
  disposals.push(() => reader.close());
  return reader;
}

describe('read-only lnget database', () => {
  it('reflects newly committed payments and HTTP enrichment without reopening', () => {
    const source = fixture();
    const reader = readerFor(source.path);
    expect(reader.snapshot().records).toHaveLength(0);
    source.insert(1, 'success', 0);
    expect(reader.snapshot().records[0]?.requestStatus).toBe('pending');
    source.writer.exec('UPDATE events SET status_code=500 WHERE id=1');
    const record = reader.snapshot().records[0];
    expect(record).toMatchObject({
      id: 'lnget:1',
      network: 'regtest',
      paymentStatus: 'settled',
      requestStatus: 'failed',
      amountMsat: '100000',
      feeMsat: '1000',
      model: null,
      serviceOrigin: 'https://api.example.com',
      occurredAt: '2026-12-02T20:19:55.745Z',
    });
    source.insert(2);
    expect(reader.snapshot().records).toHaveLength(2);
  });

  it('never exports URLs, errors, secrets or invented attribution', () => {
    const source = fixture();
    source.insert(1);
    const reader = readerFor(source.path);
    const before = readFileSync(source.path);
    const snapshot = reader.snapshot();
    expect(JSON.stringify(snapshot)).not.toMatch(/secret|password|private|preimage|error_message/);
    expect(snapshot.records[0]?.agentId).toBeNull();
    expect(snapshot.records[0]?.model).toBeNull();
    expect(readFileSync(source.path)).toEqual(before);
  });

  it('keeps failed and pending payment attempts uncertain', () => {
    const source = fixture();
    source.insert(1, 'failed', 0);
    source.insert(2, 'pending', 0);
    expect(
      readerFor(source.path)
        .snapshot()
        .records.map(record => record.paymentStatus),
    ).toEqual(['unknown', 'unknown']);
  });

  it('preserves integer precision for SQLite amounts beyond safe JS integers', () => {
    const source = fixture();
    source.insert(1, 'success', 200, '9007199254740993');
    expect(readerFor(source.path).snapshot().records[0]?.amountMsat).toBe('9007199254740993000');
  });

  it('reports unsupported or invalid rows and truncation explicitly', () => {
    const source = fixture();
    source.insert(1);
    source.writer.exec("UPDATE events SET created_at='2026-02-30 20:19:55', status='success'");
    expect(readerFor(source.path).snapshot()).toMatchObject({
      omitted: 1,
      records: [],
      truncated: false,
    });
    source.writer.exec("UPDATE events SET created_at='2026-12-02 20:19:55', scheme='payment'");
    expect(readerFor(source.path).snapshot().omitted).toBe(1);
    for (let id = 2; id <= 1002; id += 1) source.insert(id);
    expect(readerFor(source.path).snapshot()).toMatchObject({ truncated: true });
    expect(readerFor(source.path).snapshot().records).toHaveLength(1000);
  });

  it('does not create a missing database', () => {
    const source = fixture();
    expect(() => openLngetReader(source.path + '.missing', 'regtest')).toThrow();
  });
  it('loads exact runner labels as they arrive, without altering unrelated records', () => {
    const source = fixture();
    source.insert(1);
    source.insert(2);
    const reader = readerFor(source.path);
    expect(reader.snapshot().records.every(record => record.model === null)).toBe(true);
    const claim = {
      version: 1,
      network: 'regtest',
      eventId: '1',
      paymentHash: 'a'.repeat(63) + '1',
      agentId: 'quote-agent',
      model: 'ollama/qwen-test',
      runId: '11111111-1111-4111-8111-111111111111',
      requestId: '22222222-2222-4222-8222-222222222222',
      recordedAt: '2026-12-03T09:00:00.000Z',
    };
    writeFileSync(source.path + '.stackr-attribution.jsonl', JSON.stringify(claim), {
      mode: 0o600,
    });
    expect(reader.snapshot().records.find(record => record.id === 'lnget:1')).toMatchObject({
      agentId: 'quote-agent',
      model: 'ollama/qwen-test',
    });
    expect(reader.snapshot().records.find(record => record.id === 'lnget:2')?.model).toBeNull();
    writeFileSync(source.path + '.stackr-attribution.jsonl', '{incomplete');
    expect(reader.snapshot().records.every(record => record.model === null)).toBe(true);
    expect(reader.snapshot().records).toHaveLength(2);
  });
});
