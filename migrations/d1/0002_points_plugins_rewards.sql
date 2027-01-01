ALTER TABLE neptune_profiles ADD COLUMN bonus_points INTEGER NOT NULL DEFAULT 0 CHECK (bonus_points >= 0);
-- Points ledger and connected-plugin foundations. Existing profiles and balances are preserved.
CREATE TABLE IF NOT EXISTS neptune_points_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  delta INTEGER NOT NULL CHECK (delta <> 0),
  reason TEXT NOT NULL CHECK (length(reason) <= 80),
  request_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(metadata)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS neptune_points_request_unique
  ON neptune_points_ledger(user_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS neptune_points_user_created_idx
  ON neptune_points_ledger(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS neptune_plugin_connections (
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  provider_username TEXT NOT NULL,
  encrypted_access_token TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, provider)
);
CREATE TABLE IF NOT EXISTS neptune_oauth_states (
  state_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS neptune_oauth_states_expiry_idx
  ON neptune_oauth_states(expires_at);
CREATE TABLE IF NOT EXISTS neptune_reward_events (
  provider_event_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  points INTEGER NOT NULL CHECK (points > 0),
  status TEXT NOT NULL CHECK (status IN ('verified','rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS neptune_reward_user_created_idx
  ON neptune_reward_events(user_id, created_at DESC);
