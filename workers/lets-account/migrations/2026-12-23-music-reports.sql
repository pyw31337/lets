-- v6 (2026-12-23) — 렛츠뮤직 곡 신고와 자동 내림
-- D1: lets-account (e173e760-1e0a-4b94-8e76-f267e164e94b). 새 표만 만든다. 여러 번 실행해도 안전하다.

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
