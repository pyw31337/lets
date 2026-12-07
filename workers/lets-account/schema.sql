-- lets-account D1 스키마 (2026-12-08)
-- D1 데이터베이스: lets-account (e173e760-1e0a-4b94-8e76-f267e164e94b)

CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE,
  pw_hash    TEXT,                       -- pbkdf2$100000$salt$hash (OAuth 전용 계정은 NULL)
  name       TEXT NOT NULL DEFAULT '',
  avatar     TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider     TEXT NOT NULL,
  provider_uid TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  email        TEXT DEFAULT '',
  linked_at    TEXT NOT NULL,
  PRIMARY KEY (provider, provider_uid)
);
CREATE INDEX IF NOT EXISTS idx_oauth_user ON oauth_accounts(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,           -- 토큰 원문은 저장하지 않는다 (SHA-256)
  user_id    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ua         TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS settings (
  user_id    TEXT PRIMARY KEY,
  theme      TEXT NOT NULL DEFAULT 'light',   -- light | dark | system
  font_scale TEXT NOT NULL DEFAULT 'md',      -- sm | md | lg
  data       TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reactions (
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,                   -- music | art
  item_id    TEXT NOT NULL,
  value      INTEGER NOT NULL,                -- 1 좋아요 · -1 싫어요
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, app, item_id)
);
CREATE INDEX IF NOT EXISTS idx_reactions_user ON reactions(user_id, app, updated_at DESC);

CREATE TABLE IF NOT EXISTS playlists (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,
  name       TEXT NOT NULL,
  desc       TEXT DEFAULT '',
  cover      TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_playlists_user ON playlists(user_id, app, updated_at DESC);

CREATE TABLE IF NOT EXISTS playlist_items (
  playlist_id TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  pos         INTEGER NOT NULL DEFAULT 0,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (playlist_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_items_playlist ON playlist_items(playlist_id, pos);
