import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';

import { makePilotStore } from './pilot-store.mjs';

const configPath = fileURLToPath(new URL('./wrangler.jsonc', import.meta.url));

test('Stackr alert storage on a fresh local D1 database', async (t) => {
  const platform = await getPlatformProxy({ configPath, persist: false, remoteBindings: false });
  t.after(() => platform.dispose());
  const db = platform.env.DB;
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await db.batch(
    schema
      .replace(/^--.*$/gm, '')
      .split(';')
      .map((sql) => sql.trim())
      .filter(Boolean)
      .map((sql) => db.prepare(sql))
  );
  const store = makePilotStore(db);
  const a = 'fixture-owner-a';
  const b = 'fixture-owner-b';
  const subscription = {
    id: 'sub',
    walletId: 'watched',
    protocol: 'zest',
    warn: 0.8,
    critical: 0.95,
    cooldownSeconds: 21600,
  };
  const dummyWallet = { id: 'watched', chain: 'stx', address: 'synthetic-a' };
  const list = async (owner) => (await store.listSubscriptions(owner)).results;

  await t.test('rejects a subscription pointing to another owner’s wallet', async () => {
    await store.addWallet(a, dummyWallet);
    await assert.rejects(store.addSubscription(b, subscription), /FOREIGN KEY/i);
    assert.deepEqual(await list(b), []);
  });

  await t.test('keeps records separate even when owners use the same local IDs', async () => {
    await store.addSubscription(a, subscription);
    await store.addWallet(b, { ...dummyWallet, address: 'synthetic-b' });
    await store.addSubscription(b, subscription);
    assert.equal((await list(a))[0].address, 'synthetic-a');
    assert.equal((await list(b))[0].address, 'synthetic-b');
  });

  await t.test('rejects a duplicate and invalid settings', async () => {
    await assert.rejects(store.addSubscription(a, { ...subscription, id: 'duplicate' }), /UNIQUE/i);
    await assert.rejects(
      store.addSubscription(a, { ...subscription, id: 'low', protocol: 'granite', critical: 0.5 }),
      /CHECK/i
    );
    await assert.rejects(
      store.addSubscription(a, {
        ...subscription,
        id: 'short',
        protocol: 'granite',
        cooldownSeconds: 299,
      }),
      /CHECK/i
    );
  });

  await t.test(
    'rejects stale cooldown state updates and leaves the other owner untouched',
    async () => {
      const attempt = (band) => store.saveState(a, 'sub', 0, { band, alertedAtMs: 1760000000000 });
      const results = await Promise.all([attempt('warn'), attempt('critical')]);
      assert.deepEqual(results.toSorted(), [false, true]);
      const [row] = await list(a);
      assert.equal(row.state_revision, 1);
      assert.equal(row.last_alerted_at_ms, 1760000000000);
      assert.equal((await list(b))[0].state_revision, 0);
      assert.equal(
        await store.saveState('missing', 'sub', 0, { band: 'critical', alertedAtMs: 1 }),
        false
      );
    }
  );

  await t.test('removes only the deleted wallet’s subscriptions', async () => {
    await store.deleteWallet(a, 'watched');
    assert.deepEqual(await list(a), []);
    assert.equal((await list(b)).length, 1);
  });
});
