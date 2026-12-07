-- lets-account v2 마이그레이션 (2026-12-08)
-- 기존 v1 DB(users·settings·reactions·playlists·playlist_items)에 활동·알림 표와
-- reactions 메타데이터 열을 더한다. 여러 번 실행해도 안전하도록
-- 이미 있는 표·열은 건드리지 않는다 (아래는 schema.sql 과 같은 정의).
-- 실행: python3 scripts/apply_schema.py (PRAGMA table_info 확인 후 ALTER)

CREATE TABLE IF NOT EXISTS recent_views (
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  subtitle   TEXT NOT NULL DEFAULT '',
  image_url  TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL DEFAULT '',
  viewed_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, app, item_id)
);
CREATE INDEX IF NOT EXISTS idx_views_user ON recent_views(user_id, viewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_views_app ON recent_views(user_id, app, viewed_at DESC);

CREATE TABLE IF NOT EXISTS comments (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  item_title TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_user ON comments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_item ON comments(user_id, app, item_id, created_at DESC);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  subtitle   TEXT NOT NULL DEFAULT '',
  image_url  TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, app, item_id)
);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'info',
  title      TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL DEFAULT '',
  image_url  TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT NOT NULL DEFAULT '',
  read_at    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_unread ON notifications(user_id, read_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key <> '';

CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,
  inapp      INTEGER NOT NULL DEFAULT 1,
  email      INTEGER NOT NULL DEFAULT 0,
  push       INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, app)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  ua         TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_ok_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);

-- reactions 메타데이터 (ALTER 는 apply_schema.py 가 처리)
-- ALTER TABLE reactions ADD COLUMN title TEXT NOT NULL DEFAULT '';
-- ALTER TABLE reactions ADD COLUMN subtitle TEXT NOT NULL DEFAULT '';
-- ALTER TABLE reactions ADD COLUMN image_url TEXT NOT NULL DEFAULT '';
-- ALTER TABLE reactions ADD COLUMN target_url TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_reactions_all ON reactions(user_id, updated_at DESC);
