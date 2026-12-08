-- Local pilot only. Never apply this to a production database.
-- Owner IDs represent subjects authenticated upstream, not values trusted from clients.
CREATE TABLE watched_wallets (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  chain TEXT NOT NULL CHECK (chain IN ('btc', 'eth', 'stx', 'sol', 'sui')),
  address TEXT NOT NULL CHECK (length(address) > 0),
  PRIMARY KEY (owner_id, id),
  UNIQUE (owner_id, chain, address)
) STRICT;

CREATE TABLE alert_subscriptions (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  wallet_id TEXT NOT NULL,
  protocol TEXT NOT NULL CHECK (protocol IN ('aave-v3', 'kamino', 'zest', 'granite')),
  warn_threshold REAL NOT NULL DEFAULT 0.8 CHECK (warn_threshold > 0 AND warn_threshold <= 1),
  critical_threshold REAL NOT NULL DEFAULT 0.95
    CHECK (critical_threshold >= warn_threshold AND critical_threshold <= 1),
  cooldown_seconds INTEGER NOT NULL DEFAULT 21600 CHECK (cooldown_seconds >= 300),
  last_band TEXT NOT NULL DEFAULT 'ok' CHECK (last_band IN ('ok', 'warn', 'critical')),
  last_alerted_at_ms INTEGER CHECK (last_alerted_at_ms >= 0),
  state_revision INTEGER NOT NULL DEFAULT 0 CHECK (state_revision >= 0),
  PRIMARY KEY (owner_id, id),
  UNIQUE (owner_id, wallet_id, protocol),
  FOREIGN KEY (owner_id, wallet_id) REFERENCES watched_wallets (owner_id, id)
    ON DELETE CASCADE
) STRICT;
