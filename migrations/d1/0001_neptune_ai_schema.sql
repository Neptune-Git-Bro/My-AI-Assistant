-- Neptune AI data store in Cloudflare D1.
-- Supabase Auth remains the identity provider. This schema contains Neptune AI
-- data only and intentionally excludes all shared identity and Wallet tables.

CREATE TABLE IF NOT EXISTS neptune_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT,
  tier TEXT NOT NULL DEFAULT 'free',
  credits INTEGER NOT NULL DEFAULT 15 CHECK (credits >= 0),
  credits_reset_at TEXT NOT NULL DEFAULT (datetime('now', '+7 days')),
  custom_memory TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS neptune_profiles_reset_idx
  ON neptune_profiles(credits_reset_at);

CREATE TABLE IF NOT EXISTS neptune_chats (
  user_id TEXT NOT NULL,
  chat_id TEXT NOT NULL CHECK (length(chat_id) BETWEEN 1 AND 100),
  title TEXT NOT NULL DEFAULT 'New chat' CHECK (length(title) <= 200),
  workspace_id TEXT,
  messages TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(messages) AND json_type(messages) = 'array'),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, chat_id)
);

CREATE INDEX IF NOT EXISTS neptune_chats_user_updated_idx
  ON neptune_chats(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS neptune_voice_usage (
  user_id TEXT NOT NULL,
  usage_date TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (user_id, usage_date)
);

CREATE TABLE IF NOT EXISTS neptune_guest_usage (
  guest_key TEXT PRIMARY KEY NOT NULL CHECK (length(guest_key) = 64),
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
