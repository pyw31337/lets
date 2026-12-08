-- lets-account D1 — v3 (2026-12-08)
-- 좋아요(하트)와 취향 표시(추천해요·별로예요)를 데이터에서도 나눈다.
--   · 좋아요(하트, 스크랩·마이페이지 수집) → bookmarks  (기존 그대로, 앱에서는 /me/likes)
--   · 취향 표시(따봉 👍/👎, 맞춤 추천 학습)   → reactions  (값 1 / -1, 앱에서는 /me/preferences)
-- 지금까지 reactions.value=1 로 저장돼 있던 '좋아요'는 의미가 좋아요(하트)였으므로
-- bookmarks 로 한 번 옮겨 두고, reactions 행은 취향 신호로 남긴다(둘 다 보존, 중복은 무시).

ALTER TABLE reactions ADD COLUMN tags TEXT NOT NULL DEFAULT '';

INSERT OR IGNORE INTO bookmarks (user_id,app,item_id,title,subtitle,image_url,target_url,created_at)
  SELECT user_id,app,item_id,title,subtitle,image_url,target_url,updated_at
    FROM reactions WHERE value=1;
