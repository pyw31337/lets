# 렛츠뮤직 창작자 업로드 — 설계 (초안 2026-12-23)

자기 음악을 알리고 싶은 사람이 곡을 직접 올리고, 듣는 사람은 **렛츠뮤직 플레이어에서 바로** 듣는다.
외부 플레이어를 끼워 넣지 않는다. 이 문서는 설계이며 아직 구현된 것은 없다.

## 1. 결정 요약

| 항목 | 정한 것 | 이유 |
|---|---|---|
| 공개 방식 | 올리면 비공개 대기 → 운영자가 듣고 승인 → 공개 | 권리 문제와 도배를 공개 전에 거른다 |
| 시작 규모 | 초대 코드로 20~30팀 | 지금 계정 서버에는 이메일 확인·가입 횟수 제한이 없다 |
| 파일 | MP3, 20MB 이하, 45초~15분 | Workers 무료 플랜은 요청당 CPU 10ms라 서버에서 변환할 수 없다 |
| 서버 | 새 Worker `lets-music-api` + 새 D1 `lets-music` | 계정 DB에는 개인 자산(`user_assets`)이 있어 업로드 기능이 직접 닿지 않게 한다 |
| 저장소 | 새 R2 버킷 `letsmusic-uploads`, 공개 주소 없음 | 승인 전 파일이 새지 않고, 내리는 즉시 재생이 멈춘다 |
| 재생 주소 | Worker가 상태를 확인하고 Range로 전달 | `r2.dev`는 Cloudflare가 개발용으로 안내하고 속도 제한이 있다 |

## 2. 화면

모바일 320px 기준. 상단 메뉴는 늘리지 않고 마이페이지에서 들어간다.

1. **내 음악 올리기** (`upload.html`) — 한 화면에 한 단계
   1. 파일: MP3와 표지(선택). 길이·용량은 고르는 즉시 확인
   2. 곡 정보: 제목, 활동명, 장르, 무드, 소개 300자, 바깥 링크 최대 3개
   3. 만든 방법: 직접 만듦 / AI 활용(사람이 편집) / AI 생성. AI면 도구와 요금제를 고른다
   4. 이용 조건: §4의 네 가지 중 하나
   5. 확인: §4의 동의 항목 → 올리기
2. **내가 올린 음악** (마이페이지) — 검토 중 / 공개 / 반려(사유) / 내림. 수정·내리기·삭제
3. **창작자 페이지** (`creator.html?id=`) — 소개, 링크, 공개한 곡, 전체 재생
4. **새로 올라온 음악** — 홈과 탐색의 선반 하나. 공개곡이 6곡 미만이면 숨긴다
5. **권리 신고** — 창작자 곡 상세에서 바로. 로그인 없이도 가능
6. **검토함** — 운영자 전용. 듣기, 동의 기록 보기, 승인/반려, 신고 처리

공개된 곡은 기존 곡과 같은 형식(`id: cr-…`, `lic`, `licUrl`, `source_type`)으로 합친다.
그래서 액자 모드, 재생목록, 좋아요, 취향 추천이 따로 만들 것 없이 이어진다.

## 3. 흐름

```
브라우저 ── 로그인 토큰 ──▶ lets-music-api ──▶ lets-account /auth/me (본인 확인)
   │  SHA-256 계산               │
   └─ MP3 전송 ────────────────▶ ├─ R2 letsmusic-uploads (비공개, 해시 대조)
                                 └─ D1 lets-music (곡·동의·신고)
검토함 ── 승인 ──▶ status=public ──▶ 공개 목록 + 재생 가능 + 창작자에게 알림
신고·내리기 ────▶ status=blocked/withdrawn ──▶ 다음 재생 요청부터 410
```

- **해시:** 브라우저가 계산해 보내고 R2 `put`의 `sha256` 옵션으로 대조한다. 어긋나면 저장되지 않는다. 키는 `audio/<sha256>.mp3` (RULE #74).
- **같은 파일:** 이미 있으면 새로 저장하지 않되, 다른 계정이 올린 것이면 검토함에 "같은 파일 있음"을 띄운다.
- **형식 확인:** Worker는 앞부분만 읽어 MP3인지 본다. 확장자와 MIME은 믿지 않는다.
- **표지:** 브라우저에서 긴 변 1200px WebP로 바꿔 보낸다. 다시 그리는 과정에서 위치정보 같은 EXIF도 빠진다.
- **재생:** 요청마다 D1에서 한 줄을 읽어 상태를 확인하고 206으로 전달한다. 오디오 응답은 공유 캐시에 두지 않는다(내린 곡이 캐시에 남지 않게).
- **목록:** 공개곡 목록은 60초 캐시. 하루 한 번 `music/data/creator_tracks.json`에 마지막 성공본을 남겨 서버가 멈춰도 목록은 보인다(RULE #79).
- **보관:** 원본은 매일 외장 볼트로 내려받아 둔다(RULE #78). 볼트 사본에도 삭제를 반영한다.

## 4. 권리와 동의

**이용 조건 (하나 선택)**

| 화면 문구 | 저장 값 |
|---|---|
| 렛츠뮤직에서만 들려주세요 (기본) | `LETS-ONLY` |
| 출처를 밝히면 비상업으로 나눠도 돼요 | `CC BY-NC` |
| 출처를 밝히고 고치지 않으면 비상업으로 나눠도 돼요 | `CC BY-NC-ND` |
| 출처만 밝히면 자유롭게 써도 돼요 | `CC BY` |

CC는 한번 공개하면 이미 받아 간 사람의 이용을 되돌릴 수 없다는 점을 고르기 전에 알린다.

**필수 확인**

- 내가 만들었거나, 함께 만든 사람 모두에게 허락받았다(작곡·작사·연주·녹음).
- 음악저작권협회 등 신탁단체에 맡긴 곡이 아니다. 맡긴 곡은 1차에서 받지 않는다.
- 커버곡이나 허락받지 않은 샘플이 없고, 실제 가수의 목소리를 흉내 내지 않았다.
- AI 곡이면 해당 서비스에서 정식으로 내려받은 파일이고, 그 요금제에서 비상업 공개가 허용된다.
- 만 14세 이상이다. 언제든 내릴 수 있다는 점을 안내받았다.

동의는 문구 버전, 문구 해시, 시각과 함께 저장한다. 문구가 바뀌면 다음 업로드부터 새로 받는다.

**신고 처리** (저작권법 제102조·제103조 절차를 따르되, 공개 전 원문과 전문가 확인 필요)

1. 요구를 받을 담당자와 연락처를 사이트에 공지한다.
2. 신고자는 이름, 연락처, 권리 근거를 적는다. 근거가 갖춰진 신고는 곧바로 재생을 멈추고 양쪽에 알린다.
3. 올린 사람이 정당한 권리를 소명하면 절차에 따라 다시 공개한다.
4. 침해가 확인된 계정은 새 업로드를 막는다. 근거 없는 신고로 곡이 내려가지 않게, 근거가 비어 있으면 멈추지 않고 검토함에만 올린다.

## 5. 데이터 (D1 `lets-music`)

```sql
CREATE TABLE creators (
  user_id TEXT PRIMARY KEY,              -- lets-account 사용자 id. 이메일은 복사하지 않는다
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  links_json TEXT NOT NULL DEFAULT '[]',
  upload_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE tracks (
  id TEXT PRIMARY KEY,                   -- cr-…
  user_id TEXT NOT NULL REFERENCES creators(user_id),
  status TEXT NOT NULL CHECK (status IN ('uploading','pending','public','rejected','withdrawn','blocked')),
  title TEXT NOT NULL,
  meta_json TEXT NOT NULL,               -- 장르·무드·소개·길이
  origin TEXT NOT NULL CHECK (origin IN ('human','ai_assisted','ai')),
  ai_tool TEXT NOT NULL DEFAULT '',
  ai_plan TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL,
  audio_sha TEXT NOT NULL,
  audio_bytes INTEGER NOT NULL,
  cover_sha TEXT NOT NULL DEFAULT '',
  review_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX idx_tracks_user ON tracks(user_id, created_at DESC);
CREATE INDEX idx_tracks_status ON tracks(status, published_at DESC);
CREATE INDEX idx_tracks_sha ON tracks(audio_sha);
CREATE TABLE consents (
  track_id TEXT NOT NULL, version TEXT NOT NULL, text_sha TEXT NOT NULL, agreed_at TEXT NOT NULL,
  PRIMARY KEY (track_id, version)
);
CREATE TABLE reports (
  id TEXT PRIMARY KEY, track_id TEXT NOT NULL, reporter_json TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT
);
CREATE TABLE invites (
  code_hash TEXT PRIMARY KEY, uses_left INTEGER NOT NULL, expires_at TEXT NOT NULL
);
```

## 6. API (`lets-music-api`)

| 주소 | 권한 | 하는 일 |
|---|---|---|
| `POST /creators` | 로그인 + 초대 코드 | 창작자 등록 |
| `POST /tracks` | 창작자 | 곡 정보와 동의 저장, `uploading` |
| `PUT /tracks/:id/audio` · `/cover` | 본인 | 파일 전송 → 오디오가 끝나면 `pending` |
| `PATCH` · `DELETE /tracks/:id` | 본인 | 수정, 내리기, 삭제. 파일을 바꾸면 다시 검토 |
| `GET /tracks` · `/creators/:slug` | 누구나 | 공개곡만 |
| `GET /audio/:id` | 누구나(공개곡) | Range 재생 |
| `POST /reports` | 누구나 | 권리 신고 |
| `/admin/*` | Cloudflare Access | 검토, 승인, 반려, 신고 처리. Worker가 Access 토큰 서명을 직접 검증 |

- **한도:** 한 사람당 대기 3곡, 하루 3곡, 전체 30곡. 버킷 전체 10GB(약 1,700곡)에서 새 업로드를 멈춘다.
- **CORS:** `https://pyw31337.github.io`만 허용한다. 계정 서버처럼 `*.pages.dev` 전체를 열지 않는다.
- **글과 링크:** 저장한 글은 항상 이스케이프하고, 링크는 `https`만 받는다.

## 7. 기존 코드에서 바꿀 곳

- `lets-account` `deleteAccount`: 계정을 지울 때 창작자 정보와 파일도 지우도록 새 API를 부른다. 지금은 계정 DB만 지운다.
- `lets-account` 알림: 승인·반려·신고 알림에 기존 내부 알림 기능을 쓴다. 이 기능은 `NOTIFY_SECRET`이 없으면 로그인 서명 키 `AUTH_SECRET`을 대신 받으므로, 먼저 `NOTIFY_SECRET`을 따로 만들고 새 Worker에는 그것만 넣는다.
- `music/assets/core.js`: 카탈로그를 읽은 뒤 창작자 곡을 합친다. 서버가 응답하지 않아도 기존 곡은 그대로 뜬다.
- `music/assets/views/player.js`: 창작자 곡이면 "원본 아카이브" 대신 창작자 페이지와 신고로 연결한다.
- `music/scripts/build_playable.py`: 합치지 않는다. 창작자 곡은 별도 파일로 둬야 내린 곡이 카탈로그에 남지 않는다.

## 8. 비용과 한도

- 4분 192kbps 한 곡이 약 6MB. 10GB를 다 써도 월 약 $0.15(무료 10GB는 렛츠아트 등이 이미 쓰고 있다고 보고 계산).
- R2 전송료는 없다. Workers 무료 요청은 계정 전체 하루 10만 건이고 재생 한 번에 보통 여러 건이 든다. 하루 5만 건을 넘으면 유료 플랜(월 $5)을 검토한다.
- D1 무료 한도도 계정 전체가 나눠 쓴다. 다른 서비스가 한도를 넘기면 창작자 곡 재생도 멈출 수 있다.

## 9. 순서와 완료 기준

| 단계 | 내용 | 완료 기준 |
|---|---|---|
| 1. 서버 | Worker, D1, R2, 업로드·재생·내리기 | 승인 전 곡은 남이 재생할 수 없고, 내린 뒤 다음 요청이 410 |
| 2. 올리기 화면 | 업로드, 내가 올린 음악 | 320px에서 휴대폰으로 끝까지 올릴 수 있음 |
| 3. 검토·신고 | 검토함, 신고 창구, 동의 기록 | 신고 → 재생 중단 → 양쪽 알림이 한 번에 됨 |
| 4. 듣기 | 카탈로그 합치기, 창작자 페이지, 선반 | 창작자 곡이 액자·재생목록·좋아요에서 동작 |
| 5. 초대 공개 | 20~30팀 | 한 달 운영 뒤 검토 시간과 신고 수로 공개 전환 판단 |
| 6. 교류 | 공개 응원 댓글, 팔로우 | 5단계 결과를 보고 따로 설계 |

초대제를 풀기 전에 이메일 확인, Turnstile, 가입·업로드 횟수 제한을 먼저 넣는다.

## 10. 영우님이 정할 것

1. 신고를 받을 담당자 이름과 연락처. 사이트에 공개되므로 개인 메일이 아닌 전용 주소를 권한다.
2. 처음 초대할 팀과, AI 생성곡을 처음부터 받을지(권장: 받되 표시하고 새 음악 선반의 절반 이하로).
3. 동의 문구와 신고 절차의 전문가 확인(한국저작권위원회 상담 등).
