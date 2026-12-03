import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentPaymentPlan } from './plan.js';

export function paymentFixture() {
  const directory = mkdtempSync(join(tmpdir(), 'stackr-agent-test-'));
  const eventsDb = join(directory, 'events.db');
  const db = new DatabaseSync(eventsDb);
  db.exec(
    'CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT, method TEXT, scheme TEXT, status TEXT, status_code INTEGER, payment_hash TEXT, amount_sat INTEGER, fee_sat INTEGER)',
  );
  const plan: AgentPaymentPlan = {
    version: 1,
    network: 'regtest',
    agentId: 'quote-agent',
    model: 'test-model',
    lngetBinary: '/test/bin/lnget',
    lndHost: '127.0.0.1:18410',
    tlsCert: '/test/tls.cert',
    macaroon: '/test/admin.macaroon',
    eventsDb,
    runtimeDirectory: directory,
    serviceUrl: 'http://127.0.0.1:18430/api/cheap/quote',
  };
  function insert(url: string, hash = 'a'.repeat(64)) {
    db.prepare(
      "INSERT INTO events (url,method,scheme,status,status_code,payment_hash,amount_sat,fee_sat) VALUES (?,'GET','l402','success',200,?,100,1)",
    ).run(url, hash);
  }
  function dispose() {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
  return { plan, db, insert, dispose };
}
