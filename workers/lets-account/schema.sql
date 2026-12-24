-- lets-account D1 스키마 (v2 · 2026-12-08)
-- D1 데이터베이스: lets-account (e173e760-1e0a-4b94-8e76-f267e164e94b)
-- 새 DB 라면 이 파일을 그대로 실행한다. 기존 DB 는 migrations/2026-12-08-v2.sql 을 쓴다.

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

-- 취향 표시 — '추천해요'(1)·'별로예요'(-1). 맞춤 추천을 배우는 신호이며, 하트 좋아요와는 다른 표다.
-- 앱에서는 /me/preferences 로 읽고 쓴다(옛 경로 /me/reactions).
CREATE TABLE IF NOT EXISTS reactions (
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  value      INTEGER NOT NULL,                -- 1 추천해요 · -1 별로예요
  tags       TEXT NOT NULL DEFAULT '',        -- 취향 축 JSON 배열 (["장르:재즈","국가:한국"])
  title      TEXT NOT NULL DEFAULT '',
  subtitle   TEXT NOT NULL DEFAULT '',
  image_url  TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, app, item_id)
);
CREATE INDEX IF NOT EXISTS idx_reactions_user ON reactions(user_id, app, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_reactions_all ON reactions(user_id, updated_at DESC);

-- 최근 본 기록 — 같은 콘텐츠는 한 행으로 두고 viewed_at 만 갱신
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

-- 댓글·메모 — 내가 남긴 기록(비공개). 콘텐츠로 바로 이동하는 target_url 을 함께 둔다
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

-- 좋아요(하트) — 마이페이지에 모으는 스크랩 목록. 앱에서는 /me/likes 로 읽고 쓴다.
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

-- 인앱 알림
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

-- 서비스별 알림 수신 설정
CREATE TABLE IF NOT EXISTS notification_prefs (
  user_id    TEXT NOT NULL,
  app        TEXT NOT NULL,                 -- 서비스 키 또는 '*' (모든 서비스 기본값)
  inapp      INTEGER NOT NULL DEFAULT 1,
  email      INTEGER NOT NULL DEFAULT 0,
  push       INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, app)
);

-- 웹 푸시 구독 (발송은 VAPID 키를 가진 워커·워크플로가 한다)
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

-- 내 자산·부채 비공개 원장 — 렛츠에셋 마이페이지(#/me). 로그인 본인만 읽고 쓴다.
-- 공개 정적 파일에는 어떤 값도 두지 않고 이 표에서만 꺼낸다(/me/assets).
CREATE TABLE IF NOT EXISTS user_assets (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL,
  category         TEXT NOT NULL,              -- stock | etf | realestate | cash | debt | pension | other
  symbol_or_code   TEXT NOT NULL DEFAULT '',   -- 종목코드·티커 또는 단지코드
  name             TEXT NOT NULL,
  quantity         REAL,
  avg_price        REAL,
  currency         TEXT NOT NULL DEFAULT 'KRW',
  manual_value_krw REAL,
  meta_json        TEXT NOT NULL DEFAULT '{}',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_user ON user_assets(user_id, category, created_at);

-- 비밀번호 찾기(재설정 코드) — v5 (2026-12-10). 코드 원문은 저장하지 않고 SHA-256 해시만 둔다.
CREATE TABLE IF NOT EXISTS password_resets (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 0,
  used_at    TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pwresets_user ON password_resets(user_id, created_at DESC);

-- 신고 원문. 신고자 IP 는 저장하지 않고 하루짜리 해시만 둔다. 연락처는 180일 뒤 지운다.
CREATE TABLE IF NOT EXISTS music_reports (
  id         TEXT PRIMARY KEY,
  track_id   TEXT NOT NULL,
  reason     TEXT NOT NULL,              -- owner | rights | content | info
  detail     TEXT NOT NULL DEFAULT '',
  contact    TEXT NOT NULL DEFAULT '',
  ip_hash    TEXT NOT NULL DEFAULT '',
  hid        INTEGER NOT NULL DEFAULT 0, -- 이 신고로 곡이 자동으로 내려갔으면 1
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mreports_track ON music_reports(track_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mreports_time ON music_reports(created_at);

-- 곡마다 한 줄. hidden·removed 만 사이트에서 빠진다.
CREATE TABLE IF NOT EXISTS music_blocks (
  track_id   TEXT PRIMARY KEY,
  status     TEXT NOT NULL,              -- pending 확인 필요 | hidden 자동으로 내림 | kept 다시 공개 | removed 완전히 내림
  reviewed   INTEGER NOT NULL DEFAULT 0, -- 관리자가 한 번이라도 판단했으면 1 (이후 자동으로 내리지 않는다)
  title      TEXT NOT NULL DEFAULT '',
  artist     TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mblocks_status ON music_blocks(status, updated_at DESC);
