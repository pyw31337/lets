#!/usr/bin/env python3
"""각 서비스 /admin 이 만든 공개 상태 파일(data/admin/status.json)을 모아 허브 스냅샷과 운영 로그를 남긴다.

- 입력: 서비스별 <site>/data/admin/status.json (공통 키트 lets_service_admin_status_v1 · 렛츠피플 people_admin_status_v1 형식)
- 출력: data/hub/admin_status.json  (서비스별 현재 요약)
        data/hub/ops_log.jsonl      (바뀐 것만 한 줄씩 — 상태 전환·높음 점검 항목 생김/해소·수집 실패/복구, 최근 3000줄 유지)
원칙(RULE #75): 받은 값만 옮긴다. 받지 못하면 ok=false 로 기록하고 값을 채우지 않는다. 토큰·비밀값은 다루지 않는다(공개 파일만).
"""
from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/hub/admin_status.json"
LOG = ROOT / "data/hub/ops_log.jsonl"
KEEP_LINES = 3000
# id, 이름, 사이트 주소, 표준 /admin 주소(없으면 None)
SERVICES = [
    ("people", "렛츠피플", "https://pyw31337.github.io/people/"), ("asset", "렛츠에셋", "https://pyw31337.github.io/asset/"),
    ("law", "렛츠로", "https://pyw31337.github.io/law/"), ("insu", "렛츠인슈", "https://pyw31337.github.io/insu/"),
    ("art", "렛츠아트", "https://pyw31337.github.io/art/"), ("news", "뉴스보드", "https://pyw31337.github.io/news/"),
    ("meat", "렛츠미트", "https://pyw31337.github.io/meat/"), ("metro", "렛츠메트로", "https://pyw31337.github.io/metro/"),
    ("cart", "렛츠카트", "https://pyw31337.github.io/cart/"), ("pick", "렛츠픽", "https://pyw31337.github.io/pick/"),
    ("culture", "컬처플로우", "https://pyw31337.github.io/culture/"), ("camp", "렛츠캠핑", "https://pyw31337.github.io/camp/"),
    ("cctv", "렛츠CCTV", "https://pyw31337.github.io/cctv/"), ("calendar", "렛츠캘린더", "https://pyw31337.github.io/calendar/"),
    ("hair", "렛츠헤어", "https://pyw31337.github.io/hair/"),
]


def fetch(url: str):
    request = Request(url, headers={"User-Agent": "LetsHubAdminCollector/1.0", "Cache-Control": "no-cache"})
    for attempt in range(2):
        try:
            with urlopen(request, timeout=20) as response:
                return response.status, json.loads(response.read().decode("utf-8")), None
        except HTTPError as exc:
            return exc.code, None, f"HTTP {exc.code}"
        except (URLError, OSError, ValueError) as exc:
            error = type(exc).__name__
            time.sleep(1.5 * (attempt + 1))
    return None, None, error


def age_hours(ts):
    try:
        moment = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return round((datetime.now(timezone.utc) - moment).total_seconds() / 3600, 1)


def summarize(service_id: str, name: str, site: str) -> dict:
    status_code, data, error = fetch(site + "data/admin/status.json")
    row = {"id": service_id, "name": name, "site": site, "admin_url": site + "admin/", "http": status_code, "ok": False, "error": error}
    if not isinstance(data, dict):
        return row
    issues = [i for i in data.get("issues", []) if isinstance(i, dict)]
    datasets = [d for d in data.get("datasets", []) if isinstance(d, dict)]
    totals = data.get("totals") or {}
    row.update({
        "ok": True, "error": None, "schema": data.get("schema"), "generated_at": data.get("generated_at"),
        "age_hours": age_hours(data.get("generated_at")), "level": (data.get("overall") or {}).get("level"),
        "high": (data.get("overall") or {}).get("high", 0), "medium": (data.get("overall") or {}).get("medium", 0), "low": (data.get("overall") or {}).get("low", 0),
        "kpis": [{"label": k.get("label"), "value": k.get("value"), "unit": k.get("unit")} for k in data.get("kpis", [])[:6] if isinstance(k, dict)]
                 or ([{"label": "공개 프로필", "value": totals.get("profiles"), "unit": "명"}] if totals.get("profiles") else []),
        "datasets": {"total": len(datasets), "empty": sum(1 for d in datasets if d.get("records") == 0),
                     "stale": sum(1 for d in datasets if d.get("stale")), "missing": sum(1 for d in datasets if d.get("files") == 0)},
        "issues": [{"severity": i.get("severity"), "key": i.get("key"), "title": i.get("title"), "detail": (i.get("detail") or "")[:220]} for i in issues[:6]],
        "pipeline": {"last_success_at": (data.get("pipeline") or {}).get("last_success_at") or ((data.get("collect") or {}).get("last_success_at")),
                     "stages": {k: (v or {}).get("status") for k, v in ((data.get("pipeline") or {}).get("stages") or (data.get("collect") or {}).get("stages") or {}).items()}},
        "storage_bytes": (data.get("storage") or {}).get("bytes") or (data.get("storage") or {}).get("site_bytes"),
    })
    return row


def event(ts, service, kind, severity, title, detail=""):
    return {"at": ts, "service": service, "kind": kind, "severity": severity, "title": title, "detail": detail}


def diff(old: dict | None, new: dict, ts: str) -> list:
    sid, name = new["id"], new["name"]
    if old is None:
        return [event(ts, sid, "first_seen", "info", f"{name} 관리 상태 수집 시작" if new["ok"] else f"{name} 관리 상태 파일 없음", new.get("error") or "")]
    out = []
    if old.get("ok") and not new["ok"]:
        out.append(event(ts, sid, "fetch_failed", "medium", f"{name} 관리 상태를 받지 못했어요", new.get("error") or ""))
    elif not old.get("ok") and new["ok"]:
        out.append(event(ts, sid, "fetch_recovered", "info", f"{name} 관리 상태를 다시 받았어요"))
    if old.get("ok") and new["ok"]:
        if old.get("level") != new.get("level"):
            out.append(event(ts, sid, "level_changed", "high" if new.get("level") != "ok" else "info", f"{name} 상태 {old.get('level')} → {new.get('level')}"))
        before = {i["key"]: i for i in old.get("issues", []) if i.get("key")}
        after = {i["key"]: i for i in new.get("issues", []) if i.get("key")}
        for key, issue in after.items():
            if key not in before and issue.get("severity") in ("high", "medium"):
                out.append(event(ts, sid, "issue_opened", issue["severity"], f"{name}: {issue.get('title')}", issue.get("detail", "")))
        for key, issue in before.items():
            if key not in after and issue.get("severity") in ("high", "medium"):
                out.append(event(ts, sid, "issue_resolved", "info", f"{name}: 해소 — {issue.get('title')}"))
    return out


def main() -> int:
    ts = datetime.now(timezone.utc).isoformat(timespec="seconds")
    previous = {}
    try:
        previous = {s["id"]: s for s in json.loads(OUT.read_text(encoding="utf-8")).get("services", [])}
    except (OSError, ValueError):
        pass
    rows, events = [], []
    for sid, name, site in SERVICES:
        row = summarize(sid, name, site)
        # 일시적 네트워크 실패로 직전 정상 값을 지우지 않는다 — 직전 값을 유지하고 실패만 로그에 남긴다.
        if not row["ok"] and previous.get(sid, {}).get("ok") and row.get("http") in (None, 429, 500, 502, 503, 504):
            events.append(event(ts, sid, "fetch_failed", "medium", f"{name} 관리 상태를 받지 못했어요(직전 값 유지)", row.get("error") or ""))
            kept = dict(previous[sid])
            kept["stale_fetch"] = True
            rows.append(kept)
            continue
        events += diff(previous.get(sid), row, ts)
        rows.append(row)
    live = sum(1 for r in rows if r["ok"])
    snapshot = {"schema": "lets_hub_admin_status_v1", "generated_at": ts, "services": rows,
                "totals": {"services": len(rows), "with_status": live, "without_status": len(rows) - live,
                           "attention": sum(1 for r in rows if r.get("ok") and r.get("level") != "ok"),
                           "high": sum(r.get("high", 0) for r in rows if r.get("ok"))}}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(snapshot, ensure_ascii=False, indent=1) + "\n"
    old_core = None
    try:
        old_core = json.loads(OUT.read_text(encoding="utf-8"))
        old_core.pop("generated_at", None)
    except (OSError, ValueError):
        pass
    new_core = json.loads(text)
    new_core.pop("generated_at", None)
    if old_core != new_core:                         # 값이 같으면 파일을 다시 쓰지 않는다(5분마다 커밋이 쌓이지 않게)
        OUT.write_text(text, encoding="utf-8")
    if events:
        lines = LOG.read_text(encoding="utf-8").splitlines() if LOG.exists() else []
        lines += [json.dumps(e, ensure_ascii=False, separators=(",", ":")) for e in events]
        LOG.write_text("\n".join(lines[-KEEP_LINES:]) + "\n", encoding="utf-8")
    print(f"허브 관리 상태 집계: 서비스 {len(rows)}곳 중 표준 상태 파일 {live}곳 · 주의 {snapshot['totals']['attention']}곳 · 새 로그 {len(events)}줄")
    return 0


if __name__ == "__main__":
    sys.exit(main())
