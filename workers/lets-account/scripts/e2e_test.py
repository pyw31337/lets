#!/usr/bin/env python3
"""lets-account v2 end-to-end API 테스트 (테스트 계정은 끝에서 지운다)."""
import json
import time
import urllib.error
import urllib.request

BASE = "https://lets-account.pages.dev"
SECRET = open("/workspace/.lets_account_secret").read().strip().split("=", 1)[1]
EMAIL = f"e2e-{int(time.time())}@example.test"
PW = "test-pass-1234"
ok_count = 0


def call(method, path, body=None, token=None, headers=None):
    h = {"Accept": "application/json", "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
    data = None
    if body is not None:
        h["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    if token:
        h["Authorization"] = "Bearer " + token
    if headers:
        h.update(headers)
    req = urllib.request.Request(BASE + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def check(name, cond, detail=""):
    global ok_count
    print(("PASS " if cond else "FAIL ") + name + ("  " + str(detail)[:200] if not cond else ""))
    if cond:
        ok_count += 1
    else:
        raise SystemExit(f"중단: {name}")


s, j = call("POST", "/auth/signup", {"email": EMAIL, "password": PW, "name": "E2E 테스트"})
check("가입", s == 201 and j.get("token"), j)
tok = j["token"]

s, j = call("GET", "/auth/me", token=tok)
check("내 정보", s == 200 and j["user"]["email"] == EMAIL, j)

s, j = call("PUT", "/me/settings", {"theme": "dark", "font_scale": "lg"}, token=tok)
check("환경설정 저장", s == 200 and j["settings"]["theme"] == "dark", j)

s, j = call("PUT", "/me/reactions", {"app": "insu", "item": "policy-123", "value": 1,
                                     "title": "실손보험 4세대", "subtitle": "보험사 비교",
                                     "image_url": "https://pyw31337.github.io/insu/icon-192.png",
                                     "target_url": "https://pyw31337.github.io/insu/cases.html?p=123"}, token=tok)
check("좋아요 저장(메타 포함)", s == 200 and j["value"] == 1, j)
s, j = call("GET", "/me/reactions?app=insu", token=tok)
check("좋아요 조회 + target_url", s == 200 and j["items"][0]["target_url"].endswith("?p=123"), j)

s, j = call("POST", "/me/views", {"app": "news", "item": "/news/t/v2/abc", "title": "오늘의 뉴스",
                                  "target_url": "https://pyw31337.github.io/news/t/v2/abc"}, token=tok)
check("최근 본 기록", s == 200 and j.get("ok"), j)
for i in range(2):
    call("POST", "/me/views", {"app": "news", "item": f"/news/x/{i}", "title": f"글 {i}"}, token=tok)
s, j = call("GET", "/me/views?scope=all&limit=10", token=tok)
check("최근 본 조회", s == 200 and len(j["items"]) == 3 and j["items"][0]["title"] == "글 1", j)

s, j = call("POST", "/me/comments", {"app": "insu", "item": "policy-123", "title": "실손보험 4세대",
                                     "target_url": "https://pyw31337.github.io/insu/cases.html?p=123",
                                     "body": "약관 3조 확인 필요"}, token=tok)
check("댓글 작성", s == 201 and j["comment"]["body"], j)
cid = j["comment"]["id"]
s, j = call("PATCH", f"/me/comments/{cid}", {"body": "약관 3조·5조 확인 필요"}, token=tok)
check("댓글 수정", s == 200 and "5조" in j["comment"]["body"], j)
s, j = call("GET", "/me/comments?app=insu&item=policy-123", token=tok)
check("댓글 조회(콘텐츠별)", s == 200 and len(j["items"]) == 1, j)

s, j = call("PUT", "/me/bookmarks", {"app": "people", "item": "person/김건학", "title": "김건학",
                                     "target_url": "https://pyw31337.github.io/people/person/?q=1"}, token=tok)
check("북마크 저장", s == 200 and j["value"] == 1, j)
s, j = call("GET", "/me/bookmarks?scope=all", token=tok)
check("북마크 조회", s == 200 and len(j["items"]) == 1, j)

s, j = call("POST", "/notify", {"app": "insu", "title": "새 약관 3건", "body": "관심 보종 약관이 갱신됐습니다",
                                "url": "https://pyw31337.github.io/insu/", "email": EMAIL,
                                "dedupe_key": "insu-20261208-1"}, headers={"X-Lets-Key": SECRET})
check("내부 알림 생성", s == 200 and j["created"] == 1, j)
s, j = call("POST", "/notify", {"app": "insu", "title": "새 약관 3건", "url": "https://x/", "email": EMAIL,
                                "dedupe_key": "insu-20261208-1"}, headers={"X-Lets-Key": SECRET})
check("중복 알림 차단(dedupe)", s == 200 and j["created"] == 0 and j["skipped"] == 1, j)
s, j = call("POST", "/notify", {"app": "news", "title": "x", "email": EMAIL}, headers={"X-Lets-Key": "wrong"})
check("알림 키 검증", s == 401, j)

s, j = call("GET", "/me/notifications/unread", token=tok)
check("안 읽은 알림 수", s == 200 and j["unread"] == 1 and j["by_app"][0]["app"] == "insu", j)
s, j = call("GET", "/me/notifications?limit=10", token=tok)
check("알림 목록 + 이동 URL", s == 200 and j["items"][0]["target_url"].endswith("/insu/"), j)
nid = j["items"][0]["id"]
s, j = call("POST", "/me/notifications/read", {"ids": [nid]}, token=tok)
check("알림 읽음", s == 200 and j["updated"] == 1, j)
s, j = call("GET", "/me/notifications/unread", token=tok)
check("읽은 뒤 0", s == 200 and j["unread"] == 0, j)

s, j = call("GET", "/me/notify-prefs", token=tok)
check("알림 설정 기본값", s == 200 and j["apps"]["insu"]["inapp"] is True and j["apps"]["insu"]["push"] is False, j)
s, j = call("PUT", "/me/notify-prefs", {"app": "insu", "inapp": False, "push": True}, token=tok)
check("알림 설정 변경", s == 200 and j["apps"]["insu"]["inapp"] is False and j["apps"]["insu"]["push"] is True, j)
s, j = call("POST", "/notify", {"app": "insu", "title": "꺼진 알림", "email": EMAIL,
                                "dedupe_key": "insu-off-1"}, headers={"X-Lets-Key": SECRET})
check("설정 꺼진 서비스는 건너뜀", s == 200 and j["created"] == 0 and j["skipped"] == 1, j)

s, j = call("POST", "/me/push", {"subscription": {"endpoint": "https://fcm.googleapis.com/fcm/send/test-endpoint-1",
                                                  "keys": {"p256dh": "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", "auth": "tBHItJI5svbpez7KI4CCXg"}}}, token=tok)
check("푸시 구독 저장", s == 200 and j.get("ok"), j)
s, j = call("PUT", "/me/notify-prefs", {"app": "insu", "inapp": True, "push": True}, token=tok)
s, j = call("POST", "/notify", {"app": "insu", "title": "푸시 대상", "email": EMAIL,
                                "url": "https://pyw31337.github.io/insu/", "dedupe_key": "insu-push-1"},
            headers={"X-Lets-Key": SECRET})
check("푸시 구독이 /notify 응답에 실림", s == 200 and j["created"] == 1 and len(j["push"]) == 1, j)
s, j = call("GET", "/me/push", token=tok)
check("푸시 구독 목록", s == 200 and len(j["items"]) == 1 and "fcm" in j["items"][0]["host"], j)

s, j = call("GET", "/me/stats?app=news", token=tok)
st = j.get("stats") or {}
check("활동 통계", s == 200 and st.get("likes") == 1 and st.get("views") == 3 and st.get("comments") == 1
      and st.get("bookmarks") == 1 and st.get("views_here") == 3, j)
s, j = call("GET", "/me/activity?limit=20", token=tok)
kinds = {x["kind"] for x in j.get("items", [])}
check("통합 활동 피드", s == 200 and {"view", "like", "comment", "bookmark"} <= kinds, kinds)
s, j = call("GET", "/me/export", token=tok)
check("내보내기 JSON", s == 200 and j["user"]["email"] == EMAIL and len(j["views"]) == 3, list(j))
s, j = call("GET", "/me/sessions", token=tok)
check("세션 목록", s == 200 and any(x["current"] for x in j["items"]), j)

# 새 기기 로그인 → 다른 기기 세션 정리
s, j = call("POST", "/auth/login", {"email": EMAIL, "password": PW})
check("재로그인", s == 200 and j.get("token"), j)
tok2 = j["token"]
s, j = call("POST", "/me/sessions/revoke", {"all_others": True}, token=tok2)
check("다른 기기 로그아웃", s == 200, j)
s, j = call("GET", "/auth/me", token=tok)
check("정리된 기기 토큰은 만료", s == 401, j)

# 계정 삭제 → 남은 데이터 없음
s, j = call("DELETE", "/auth/me", {"password": PW}, token=tok2)
check("계정 삭제", s == 200 and j.get("deleted"), j)
s, j = call("POST", "/auth/login", {"email": EMAIL, "password": PW})
check("삭제된 계정 로그인 불가", s == 401, j)
s, j = call("POST", "/notify", {"app": "insu", "title": "삭제 후", "email": EMAIL}, headers={"X-Lets-Key": SECRET})
check("삭제 후 알림 대상 없음", s == 200 and j["created"] == 0, j)

print(f"\n전체 {ok_count}개 항목 통과 · 테스트 계정 {EMAIL} 정리 완료")
