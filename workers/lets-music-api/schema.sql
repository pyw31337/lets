-- lets-music D1 스키마. 설명: ../../docs/CREATOR_UPLOAD.md
CREATE TABLE IF NOT EXISTS creators (
  user_id TEXT PRIMARY KEY,               -- lets-account 사용자 id. 이메일은 복사하지 않는다
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  links_json TEXT NOT NULL DEFAULT '[]',
  upload_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,                    -- cr-…
  user_id TEXT NOT NULL REFERENCES creators(user_id),
  status TEXT NOT NULL CHECK (status IN ('uploading','pending','public','rejected','withdrawn','blocked')),
  rev INTEGER NOT NULL DEFAULT 1,         -- 바뀔 때마다 +1. 운영자가 들은 판과 승인하는 판이 같은지 확인
  title TEXT NOT NULL,
  meta_json TEXT NOT NULL,                -- 장르·무드·소개
  origin TEXT NOT NULL CHECK (origin IN ('human','ai_assisted','ai')),
  ai_tool TEXT NOT NULL DEFAULT '',
  ai_plan TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL,
  audio_sha TEXT NOT NULL DEFAULT '',
  audio_bytes INTEGER NOT NULL DEFAULT 0,
  duration REAL NOT NULL DEFAULT 0,       -- 서버가 MP3 머리말에서 읽은 초
  cover_sha TEXT NOT NULL DEFAULT '',
  cover_bytes INTEGER NOT NULL DEFAULT 0,
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  published_at TEXT,                      -- 처음 공개한 때. 내린 뒤에도 남는다
  deleted_at TEXT                         -- 차단된 곡을 본인이 지운 때(같은 파일 재등록 방지용 기록만 남김)
);
CREATE INDEX IF NOT EXISTS idx_tracks_user ON tracks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_status ON tracks(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_audio ON tracks(audio_sha);
CREATE INDEX IF NOT EXISTS idx_tracks_cover ON tracks(cover_sha);
CREATE TABLE IF NOT EXISTS consents (
  track_id TEXT NOT NULL,
  version TEXT NOT NULL,
  text_sha TEXT NOT NULL,
  items_json TEXT NOT NULL,
  agreed_at TEXT NOT NULL,
  PRIMARY KEY (track_id, version)
);
CREATE TABLE IF NOT EXISTS reviews (      -- 검토 이력
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  track_id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  action TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  admin_sub TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_track ON reviews(track_id, id);
CREATE TABLE IF NOT EXISTS invites (
  code_hash TEXT PRIMARY KEY,
  uses_left INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attempts (     -- 하루 한도 계산. 곡을 지워도 줄지 않는다
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  kind TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts ON attempts(user_id, day, kind);
