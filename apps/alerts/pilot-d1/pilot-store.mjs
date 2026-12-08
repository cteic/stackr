// Local-only feasibility adapter, not called by either deployed Worker.
export function makePilotStore(db) {
  return {
    addWallet(owner, { id, chain, address }) {
      return db
        .prepare('INSERT INTO watched_wallets (owner_id, id, chain, address) VALUES (?, ?, ?, ?)')
        .bind(owner, id, chain, address)
        .run();
    },
    addSubscription(owner, { id, walletId, protocol, warn, critical, cooldownSeconds }) {
      return db
        .prepare(
          `INSERT INTO alert_subscriptions
          (owner_id, id, wallet_id, protocol, warn_threshold, critical_threshold, cooldown_seconds)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(owner, id, walletId, protocol, warn, critical, cooldownSeconds)
        .run();
    },
    listSubscriptions(owner) {
      return db
        .prepare(
          `SELECT s.id, w.chain, w.address, s.protocol, s.warn_threshold, s.critical_threshold,
             s.cooldown_seconds, s.last_band, s.last_alerted_at_ms, s.state_revision
           FROM alert_subscriptions s JOIN watched_wallets w
             ON w.owner_id = s.owner_id AND w.id = s.wallet_id
           WHERE s.owner_id = ? ORDER BY s.id`,
        )
        .bind(owner)
        .all();
    },
    async saveState(owner, id, expectedRevision, { band, alertedAtMs }) {
      const result = await db
        .prepare(
          `UPDATE alert_subscriptions SET last_band = ?, last_alerted_at_ms = ?,
             state_revision = state_revision + 1
           WHERE owner_id = ? AND id = ? AND state_revision = ?`,
        )
        .bind(band, alertedAtMs, owner, id, expectedRevision)
        .run();
      return result.meta.changes === 1;
    },
    deleteWallet(owner, id) {
      return db
        .prepare('DELETE FROM watched_wallets WHERE owner_id = ? AND id = ?')
        .bind(owner, id)
        .run();
    },
  };
}
