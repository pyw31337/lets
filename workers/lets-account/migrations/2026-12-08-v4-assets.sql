-- v4 (2026-12-08) — 내 자산·몸값 비공개 원장 + 레이아웃 교정
-- D1: lets-account (e173e760-1e0a-4b94-8e76-f267e164e94b)
-- 로그인 본인만 읽고 쓰는 표다. 공개 정적 파일(asset 저장소)에는 어떤 값도 두지 않는다.
-- 여러 번 실행해도 안전하다.

CREATE TABLE IF NOT EXISTS user_assets (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL,
  category         TEXT NOT NULL,              -- stock | etf | realestate | cash | debt | pension | other
  symbol_or_code   TEXT NOT NULL DEFAULT '',   -- 종목코드·티커 또는 단지코드
  name             TEXT NOT NULL,
  quantity         REAL,                       -- 주식·ETF 보유 수량 (그 밖은 NULL)
  avg_price        REAL,                       -- 주식·ETF 평단가(원화 환산 1주 기준)
  currency         TEXT NOT NULL DEFAULT 'KRW',-- 거래 통화 KRW | USD
  manual_value_krw REAL,                       -- 부동산·현금·연금·부채 현재 가액(원)
  meta_json        TEXT NOT NULL DEFAULT '{}', -- 동호수·금리·월 상환액·기준일 등
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_user ON user_assets(user_id, category, created_at);
