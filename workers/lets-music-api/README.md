# lets-music-api — 렛츠뮤직 창작자 업로드 서버

창작자가 올린 곡을 비공개로 보관하고, 운영자가 승인한 곡만 렛츠뮤직 플레이어에 들려줍니다.
설계와 단계: [`../../docs/CREATOR_UPLOAD.md`](../../docs/CREATOR_UPLOAD.md)

**아직 배포하지 않았습니다.** D1·R2도 만들지 않았습니다.

| 파일 | 설명 |
|---|---|
| `src/index.js` | 주소 분기, 창작자·곡·재생·검토 |
| `src/mp3.js` | MP3 확인과 길이 계산(앞 64KB만 읽음) |
| `src/access.js` | 운영자 확인(Cloudflare Access 토큰 서명 검증) |
| `src/policy.js` | 한도, 이용 조건, 동의 문구 |
| `schema.sql` | D1 스키마 |

## 테스트

```bash
npm ci
npm test
```

실제 Workers 실행 환경과 로컬 D1·R2로 돕니다. 운영 자원에는 닿지 않습니다.

## 올리기 화면을 만들 때

- 크기(20MB)와 형식은 보내기 전에 브라우저에서 확인합니다. 서버는 넘친 파일을 읽지 않고 거절하므로 브라우저에는 연결 끊김으로 보일 수 있습니다.
- `PUT /tracks/:id/audio`에는 `X-Content-SHA256`(파일의 SHA-256, 16진수)이 필요합니다.
- 동의 문구와 한도는 `GET /policy`에서 읽습니다. 화면에 따로 적어 두지 않습니다.
- 공개된 곡의 정보나 파일을 바꾸면 다시 검토를 받는 동안 공개가 멈춥니다. 고치기 전에 알려 줍니다.

## 켜기 전에

1. D1 `lets-music`을 만들고 `schema.sql`을 적용한 뒤 `wrangler.toml`의 `database_id`를 채웁니다.
2. R2 `letsmusic-uploads`를 만듭니다. **공개 주소(r2.dev, 도메인)는 켜지 않습니다.**
3. Cloudflare Access로 `/admin` 주소를 보호하고 `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`를 채웁니다. 비어 있으면 운영자 주소는 모두 403입니다.
4. 동의 문구를 전문가에게 확인받고 `policy.js`의 `version`에서 `draft`를 뗍니다.
5. 신고 창구(3단계)와 계정 삭제 연동이 끝나기 전에는 초대 코드를 나눠 주지 않습니다. 지금은 렛츠 계정을 지워도 올린 곡이 남습니다.
