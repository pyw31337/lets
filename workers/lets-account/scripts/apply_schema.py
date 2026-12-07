#!/usr/bin/env python3
"""lets-account D1 스키마 적용기 (v2, 2026-12-08)

- migrations/2026-12-08-v2.sql 의 표·인덱스를 만든다(여러 번 실행해도 안전).
- reactions 표에 콘텐츠 메타데이터 열(title·subtitle·image_url·target_url)이
  없으면 ALTER 로 더한다(이미 있으면 건너뛴다).

사용:
  CLOUDFLARE_D1_TOKEN=... python3 scripts/apply_schema.py
  (토큰이 없으면 ~/.cf_d1_token 또는 ../../../../.cf_d1_token 을 읽는다)
"""
import json
import os
import pathlib
import sys
import urllib.request

ACC = "219da05ef86405073e2fa53d350a7716"
DB = "e173e760-1e0a-4b94-8e76-f267e164e94b"
HERE = pathlib.Path(__file__).resolve().parent


def token():
    t = os.environ.get("CLOUDFLARE_D1_TOKEN")
    if t:
        return t.strip()
    for p in (pathlib.Path.home() / ".cf_d1_token", HERE.parents[4] / ".cf_d1_token",
              pathlib.Path("/workspace/.cf_d1_token")):
        if p.exists():
            return p.read_text().strip()
    sys.exit("D1 토큰을 찾지 못했습니다 (CLOUDFLARE_D1_TOKEN).")


TOK = token()


def query(sql, params=None):
    body = {"sql": sql}
    if params:
        body["params"] = params
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{ACC}/d1/database/{DB}/query",
        data=json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + TOK, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        res = json.loads(r.read())
    if not res.get("success"):
        raise SystemExit(f"실패: {sql[:80]} → {res.get('errors')}")
    first = res["result"][0]
    if first.get("success") is False:
        raise SystemExit(f"실패: {sql[:80]} → {first.get('error') or first}")
    return first


def statements(path):
    out, buf = [], []
    for line in path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("--"):
            continue
        buf.append(line)
        if s.endswith(";"):
            out.append("\n".join(buf).strip().rstrip(";"))
            buf = []
    if buf:
        out.append("\n".join(buf).strip())
    return [x for x in out if x]


def columns(table):
    rows = query(f"PRAGMA table_info({table})").get("results", [])
    return {r["name"] for r in rows}


def main():
    sql_file = HERE.parent / "migrations" / "2026-12-08-v2.sql"
    stmts = statements(sql_file)
    for s in stmts:
        query(s)
    print(f"표·인덱스 {len(stmts)}개 문장 적용")

    have = columns("reactions")
    add = [("title", "TEXT NOT NULL DEFAULT ''"), ("subtitle", "TEXT NOT NULL DEFAULT ''"),
           ("image_url", "TEXT NOT NULL DEFAULT ''"), ("target_url", "TEXT NOT NULL DEFAULT ''")]
    for name, decl in add:
        if name in have:
            print(f"  reactions.{name} 이미 있음")
            continue
        query(f"ALTER TABLE reactions ADD COLUMN {name} {decl}")
        print(f"  reactions.{name} 추가")

    tables = [r["name"] for r in query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").get("results", [])]
    print("표:", ", ".join(tables))


if __name__ == "__main__":
    main()
