-- v5 (2026-12-10) — 비밀번호 찾기(재설정 코드) 표
-- D1: lets-account (e173e760-1e0a-4b94-8e76-f267e164e94b)
-- 코드 원문은 저장하지 않는다. SHA-256 해시만 저장하고, 30분 유효·1회용이다.
-- 여러 번 실행해도 안전하다.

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
