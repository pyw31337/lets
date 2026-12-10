#!/usr/bin/env python3
"""아이맥·맥미니 작업량 KST 일자별 집계 → data/machines/daily.json

원천: pyw31337/macmini-workflow-handoff 의 mac-worker/
  - results/<host>/<job_id>.json  : 실제 실행 결과(상태·소요 시간·종료 시각·작업 설명)
  - status/<host>.json            : 기기 상태(모델·가동 시간·대기 큐·LaunchAgent·디스크)

두 맥은 이 저장소의 큐를 90초마다 확인해 Pickle이 넣은 작업을 실행하고 결과를 커밋한다.
결과 파일은 지금까지 삭제 없이 누적되지만, 나중에 정리될 수 있으므로 이 스크립트는
기존 data/machines/daily.json 을 읽어 **없어진 과거 날짜를 보존한 뒤** 새 관측으로 덮어쓴다.

사용:
  python3 scripts/build_machine_daily.py --repo ../macmini-workflow-handoff
  python3 scripts/build_machine_daily.py --repo ../macmini-workflow-handoff --days 14 --today 2026-12-11

출력 계약(data/machines/daily.json):
  schema, generated_at(KST), window_days, labels, machines{imac,macmini}, days[], summary, services{}
  series.points 는 LDS §20 계약({date,count,delta,gap_days})을 그대로 따른다.
"""
from __future__ import annotations

import argparse
import json
import re
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]
DEFAULT_REPO = ROOT.parent / "macmini-workflow-handoff"
OUT = ROOT / "data" / "machines" / "daily.json"

# 서비스 판별 규칙 — 위에서부터 먼저 맞는 것. (job_id + note) 소문자 기준.
RULES = [
    ("insu",     r"insu|보험|손보|흥국|현대해상|메리츠|공시실|보험다모아|knia|약관"),
    ("cctv",     r"cctv|렛츠뷰|고속도로|서해안"),
    ("art",      r"(^|[^a-z])art([^a-z]|$)|렛츠아트|r2 고아|r2 미참조|eco 이미지|명화"),
    ("asset",    r"asset|에셋|실거래|부동산|시세|호가"),
    ("cart",     r"cart|핫딜|인기상품|에누리|번개|bunjang|루리웹|알구몬|어미새|중고|quasarzone"),
    ("law",      r"law|판례|법령"),
    ("meat",     r"meat|미트|kamis|마트"),
    ("pick",     r"(^|[^a-z])pick([^a-z]|$)|렛츠픽"),
    ("metro",    r"metro|지하철|메트로"),
    ("news",     r"news|뉴스|newsboard"),
    ("people",   r"people|인물|qid"),
    ("music",    r"music|음원|뮤직"),
    ("camp",     r"camp|캠핑"),
    ("culture",  r"culture|컬처"),
    ("limery",   r"limery|라임리"),
    ("hair",     r"hair|헤어"),
    ("hub",      r"렛츠허브|lets hub|허브"),
]
# 기기 자체 운영(진단·메모리·launchd·저장소 동기화 등)은 서비스 작업과 구분한다.
OPS_RE = (r"diag|launchd|launchagent|mem|cpu|probe|resource|baseline|reinstall|runner|worker|"
          r"git|ingest|vault|firebase|kr-compare|moyeora|python|browser|playwright|sched|queue|"
          r"handshake|stream|ip\b|ollama|keepalive|stagger|harvest|snapshot|backup|verify|pull|"
          r"version|spread|d1\b|로그|점검|진단|설치|현황|리소스|상태|확인|검증|스냅샷|백업")
SERVICE_LABEL = OrderedDict([
    ("insu", "렛츠인슈"), ("cctv", "렛츠뷰"), ("art", "렛츠아트"), ("cart", "렛츠카트"),
    ("asset", "렛츠에셋"), ("law", "렛츠로"), ("meat", "렛츠미트"), ("pick", "렛츠픽"),
    ("metro", "렛츠메트로"), ("news", "렛츠뉴스"), ("people", "렛츠피플"), ("music", "렛츠뮤직"),
    ("camp", "렛츠캠핑"), ("culture", "컬처플로우"), ("limery", "라임리"), ("hair", "렛츠헤어"),
    ("hub", "렛츠허브"), ("ops", "운영·진단"), ("other", "기타"),
])
HOSTS = OrderedDict([("imac", "집 아이맥"), ("macmini", "회사 맥미니")])
OK_STATES = {"ok"}
SEVERE_STATES = {"failed", "timeout", "error"}
SKIP_STATES = {"expired", "rejected", "canceled"}  # 실행되지 않은 작업 — 건수에는 넣고 실패로는 세지 않는다


def classify(job_id: str, note: str) -> str:
    text = (str(job_id or "") + " " + str(note or "")).lower()
    if note:  # 사람이 쓴 설명이 있으면 설명을 우선한다
        low = str(note).lower()
        for sid, pat in RULES:
            if re.search(pat, low):
                return sid
    for sid, pat in RULES:
        if re.search(pat, text):
            return sid
    if re.search(OPS_RE, text):
        return "ops"
    return "other"


def kst_dt(iso: str | None) -> datetime | None:
    if not iso:
        return None
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=KST)
    return d.astimezone(KST)


def job_at(doc: dict) -> datetime | None:
    return kst_dt(doc.get("finished_at")) or kst_dt(doc.get("started_at"))


def load_results(repo: Path) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for host in HOSTS:
        jobs = []
        for f in sorted((repo / "mac-worker" / "results" / host).glob("*.json")):
            try:
                doc = json.loads(f.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            at = job_at(doc)
            if at is None:
                continue
            status = str(doc.get("status") or "unknown")
            dur = doc.get("duration_s")
            jobs.append({
                "id": doc.get("job_id") or f.stem,
                "at": at.isoformat(),
                "date": at.strftime("%Y-%m-%d"),
                "time": at.strftime("%H:%M"),
                "status": status,
                "duration_s": round(float(dur), 1) if isinstance(dur, (int, float)) else 0,
                "service": classify(doc.get("job_id") or "", doc.get("note") or ""),
                "note": (doc.get("note") or "").strip() or "(설명 없음)",
            })
        out[host] = jobs
    return out


def load_status(repo: Path) -> dict[str, dict]:
    out = {}
    for host in HOSTS:
        p = repo / "mac-worker" / "status" / f"{host}.json"
        try:
            out[host] = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            out[host] = {}
    return out


def machine_meta(host: str, status: dict, now: datetime) -> dict:
    checked = kst_dt(status.get("checked_at"))
    agents = status.get("launch_agents") or []
    failing = [a for a in agents if a.get("last_exit") not in (0, None)]
    disks = status.get("disks") or []
    root_disk = next((d for d in disks if d.get("mount") == "/"), disks[0] if disks else {})
    queue = status.get("queue") or {}
    last = status.get("last_job") or {}
    return {
        "id": host,
        "label": HOSTS[host],
        "model": status.get("model") or None,
        "os": status.get("os") or None,
        "hostname": status.get("hostname") or None,
        "online": bool(checked and (now - checked) <= timedelta(minutes=90)),
        "status_checked_at": checked.isoformat() if checked else None,
        "uptime_hours": status.get("uptime_hours"),
        "max_parallel": status.get("max_parallel"),
        "queue": {"pending_for_host": queue.get("pending_for_host"), "pending_total": queue.get("pending_total")},
        "agents": {"total": len(agents), "failing": len(failing),
                   "items": [{"label": a.get("label"), "last_exit": a.get("last_exit")} for a in agents]},
        "disk": {"free_gb": root_disk.get("free_gb"), "percent_free": root_disk.get("percent_free")},
        "last_job": ({"id": last.get("job_id"), "status": last.get("status"),
                      "duration_s": last.get("duration_s"), "finished_at": last.get("finished_at")}
                     if last else None),
    }


def pct_points(pairs: list[tuple[str, float]], end: datetime, days: int, field: str = "count") -> dict:
    """날짜→값을 LDS §20 계약(points)으로. 창 안의 빈 날은 0(그날 실행 없음)으로 채운다."""
    if not pairs:
        return {"unit": "건", "points": []}
    start = end - timedelta(days=days - 1)
    first = max(min(p[0] for p in pairs), start.strftime("%Y-%m-%d"))
    by_date = {}
    for d, v in pairs:
        by_date[d] = by_date.get(d, 0) + v
    pts = []
    prev = None
    cur = datetime.strptime(first, "%Y-%m-%d").date()
    while cur <= end.date():
        key = cur.strftime("%Y-%m-%d")
        val = round(by_date.get(key, 0), 1)
        val = int(val) if float(val).is_integer() else val
        pt = {"date": key, "count": val, "delta": None if prev is None else round(val - prev, 1)}
        if pt["delta"] is not None and float(pt["delta"]).is_integer():
            pt["delta"] = int(pt["delta"])
        pts.append(pt)
        prev = val
        cur += timedelta(days=1)
    return {"unit": "건", "points": pts}


def aggregate(jobs: list[dict], days: int) -> dict:
    by_day: dict[str, list[dict]] = {}
    for j in jobs:
        by_day.setdefault(j["date"], []).append(j)
    day_rows = []
    for date in sorted(by_day, reverse=True):
        rows = sorted(by_day[date], key=lambda x: x["at"], reverse=True)
        services: dict[str, dict] = {}
        dur = 0.0
        ok = fail = other = 0
        for j in rows:
            dur += j["duration_s"] or 0
            if j["status"] in OK_STATES:
                ok += 1
            elif j["status"] in SEVERE_STATES:
                fail += 1
            else:
                other += 1
            sid = j["service"]
            s = services.setdefault(sid, {"id": sid, "label": SERVICE_LABEL.get(sid, sid),
                                          "jobs": 0, "ok": 0, "failed": 0, "duration_s": 0.0, "items": []})
            s["jobs"] += 1
            s["duration_s"] = round(s["duration_s"] + (j["duration_s"] or 0), 1)
            if j["status"] in OK_STATES:
                s["ok"] += 1
            elif j["status"] in SEVERE_STATES:
                s["failed"] += 1
            s["items"].append({"id": j["id"], "time": j["time"], "note": j["note"],
                               "status": j["status"], "duration_s": j["duration_s"]})
        svc_list = sorted(services.values(), key=lambda s: (-s["jobs"], s["label"]))
        day_rows.append({
            "date": date, "jobs": len(rows), "ok": ok, "failed": fail, "other": other,
            "duration_s": round(dur, 1), "services": svc_list,
            "items": [{"id": j["id"], "time": j["time"], "service": j["service"],
                       "service_label": SERVICE_LABEL.get(j["service"], j["service"]),
                       "note": j["note"], "status": j["status"], "duration_s": j["duration_s"]}
                      for j in rows],
        })
    total_ok = sum(1 for j in jobs if j["status"] in OK_STATES)
    total_fail = sum(1 for j in jobs if j["status"] in SEVERE_STATES)
    total_other = len(jobs) - total_ok - total_fail
    return {
        "days": day_rows,
        "totals": {"jobs": len(jobs), "ok": total_ok, "failed": total_fail, "other": total_other,
                   "duration_s": round(sum(j["duration_s"] or 0 for j in jobs), 1),
                   "since": min((j["date"] for j in jobs), default=None),
                   "last_at": max((j["at"] for j in jobs), default=None)},
    }


def preserve_old(out: dict, new_days: dict[str, dict], keep_days: int) -> None:
    """원천에서 사라진 과거 날짜(결과 파일 정리 등)는 기존 집계를 그대로 남긴다."""
    old = out.get("machines") or {}
    cutoff = (datetime.now(KST) - timedelta(days=keep_days)).strftime("%Y-%m-%d")
    for host in HOSTS:
        mine = {d["date"]: d for d in new_days[host]["days"]}
        kept = []
        for d in (old.get(host, {}) or {}).get("days", []) or []:
            date = d.get("date")
            if not date or date in mine or date < cutoff:
                continue
            d = dict(d)
            d["preserved"] = True          # 원천 파일이 정리되어 이전 집계에서 이어받은 날
            d["items"] = []
            for s in d.get("services", []):
                s["items"] = []
            kept.append(d)
        merged = sorted(list(mine.values()) + kept, key=lambda x: x["date"], reverse=True)
        new_days[host]["days"] = merged


def build(repo: Path, days: int, today: datetime) -> dict:
    status = load_status(repo)
    jobs = load_results(repo)
    new_days: dict[str, dict] = {}
    machines: dict[str, dict] = {}
    for host in HOSTS:
        agg = aggregate(jobs[host], days)
        new_days[host] = agg
        meta = machine_meta(host, status[host], today)
        pairs = [(d["date"], d["jobs"]) for d in agg["days"]]
        mpairs = [(d["date"], round(d["duration_s"] / 60, 1)) for d in agg["days"]]
        fpairs = [(d["date"], d["failed"]) for d in agg["days"]]
        meta.update({
            "series": {
                "jobs": pct_points(pairs, today, days),
                "minutes": {**pct_points(mpairs, today, days), "unit": "분"},
                "failed": pct_points(fpairs, today, days),
            },
            "totals": agg["totals"],
        })
        machines[host] = meta

    prev = {}
    if OUT.exists():
        try:
            prev = json.loads(OUT.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            prev = {}
    if prev:
        preserve_old(prev, new_days, keep_days=180)
        machines = {h: {**m, "days": new_days[h]["days"]} for h, m in machines.items()}
    else:
        machines = {h: {**m, "days": new_days[h]["days"]} for h, m in machines.items()}

    # 전체 일자(두 기기 합) — 최신이 위
    all_dates = sorted({d["date"] for h in machines for d in machines[h]["days"]}, reverse=True)
    days_out = []
    for date in all_dates:
        row = {"date": date, "jobs": 0, "ok": 0, "failed": 0, "duration_s": 0.0, "machines": {}}
        for host in HOSTS:
            d = next((x for x in machines[host]["days"] if x["date"] == date), None)
            if d is None:
                continue
            row["machines"][host] = {"jobs": d["jobs"], "ok": d["ok"], "failed": d["failed"],
                                     "duration_s": d["duration_s"],
                                     "services": [{"id": s["id"], "label": s["label"], "jobs": s["jobs"],
                                                   "failed": s["failed"]} for s in d["services"]]}
            row["jobs"] += d["jobs"]
            row["ok"] += d["ok"]
            row["failed"] += d["failed"]
            row["duration_s"] = round(row["duration_s"] + d["duration_s"], 1)
        days_out.append(row)

    # 서비스별 색인 (서비스 어드민 위젯이 ?service=<id> 로 바로 읽는다)
    services: dict[str, dict] = {}
    for host in HOSTS:
        for d in machines[host]["days"]:
            for s in d["services"]:
                sid = s["id"]
                svc = services.setdefault(sid, {
                    "id": sid, "label": SERVICE_LABEL.get(sid, sid), "jobs": 0, "ok": 0,
                    "failed": 0, "duration_s": 0.0, "last_at": None,
                    "machines": {h: {"jobs": 0, "ok": 0, "failed": 0, "duration_s": 0.0, "days": [], "recent": []} for h in HOSTS},
                    "recent": [],
                })
                svc["jobs"] += s["jobs"]
                svc["ok"] += s["ok"]
                svc["failed"] += s["failed"]
                svc["duration_s"] = round(svc["duration_s"] + s["duration_s"], 1)
                m = svc["machines"][host]
                m["jobs"] += s["jobs"]
                m["ok"] += s["ok"]
                m["failed"] += s["failed"]
                m["duration_s"] = round(m["duration_s"] + s["duration_s"], 1)
                m["days"].append({"date": d["date"], "jobs": s["jobs"], "failed": s["failed"], "duration_s": s["duration_s"]})
                for it in s.get("items", []):
                    at = d["date"] + "T" + it["time"]
                    if svc["last_at"] is None or at > svc["last_at"]:
                        svc["last_at"] = at
                    item = {"at": at, "date": d["date"], "machine": host, "note": it["note"],
                            "status": it["status"], "duration_s": it["duration_s"], "id": it["id"]}
                    svc["recent"].append(item)
                    m["recent"].append(item)
    for sid, svc in services.items():
        svc["recent"] = sorted(svc["recent"], key=lambda x: x["at"], reverse=True)[:15]
        for host in HOSTS:
            m = svc["machines"][host]
            m["days"] = sorted(m["days"], key=lambda x: x["date"])
            m["recent"] = sorted(m["recent"], key=lambda x: x["at"], reverse=True)[:8]
        svc["series"] = {h: pct_points([(d["date"], d["jobs"]) for d in svc["machines"][h]["days"]], today, days)
                         for h in HOSTS}

    today_key = today.strftime("%Y-%m-%d")
    yest_key = (today - timedelta(days=1)).strftime("%Y-%m-%d")

    def day_stats(date_key: str) -> dict:
        row = next((x for x in days_out if x["date"] == date_key), None)
        return {"date": date_key, "jobs": row["jobs"] if row else 0,
                "failed": row["failed"] if row else 0,
                "machines": ({h: {"jobs": v["jobs"], "failed": v["failed"]} for h, v in row["machines"].items()}
                             if row else {})}

    week_cut = [d for d in days_out if d["date"] >= (today - timedelta(days=6)).strftime("%Y-%m-%d")]
    by_service_today = {}
    for host in HOSTS:
        d = next((x for x in machines[host]["days"] if x["date"] == today_key), None)
        for s in (d["services"] if d else []):
            by_service_today[s["id"]] = by_service_today.get(s["id"], 0) + s["jobs"]

    summary = {
        "today": day_stats(today_key),
        "yesterday": day_stats(yest_key),
        "week": {"jobs": sum(d["jobs"] for d in week_cut), "failed": sum(d["failed"] for d in week_cut),
                 "from": week_cut[-1]["date"] if week_cut else None, "to": today_key},
        "by_machine": {h: machines[h]["totals"] for h in HOSTS},
        "by_service": {sid: {"label": svc["label"], "jobs": svc["jobs"], "failed": svc["failed"]}
                       for sid, svc in sorted(services.items(), key=lambda kv: -kv[1]["jobs"])},
        "by_service_today": by_service_today,
        "dates_observed": len(days_out),
    }

    doc = {
        "schema": "lets_machine_daily_v1",
        "generated_at": today.isoformat(),
        "generated_at_kst": today.strftime("%Y-%m-%d %H:%M KST"),
        "window_days": days,
        "source": {
            "repo": "pyw31337/macmini-workflow-handoff",
            "paths": ["mac-worker/results/<host>/*.json", "mac-worker/status/<host>.json"],
            "note": "두 맥이 90초마다 큐를 확인해 실행한 작업 결과와 30분 주기 상태 보고",
        },
        "labels": {h: HOSTS[h] for h in HOSTS},
        "machines": machines,
        "days": days_out,
        "services": services,
        "summary": summary,
    }
    return doc


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=str(DEFAULT_REPO), help="macmini-workflow-handoff 체크아웃 경로")
    ap.add_argument("--days", type=int, default=14, help="차트 창(일)")
    ap.add_argument("--today", default=None, help="KST 기준일 YYYY-MM-DD (기본: 지금)")
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()
    repo = Path(args.repo).expanduser().resolve()
    if not (repo / "mac-worker" / "results").is_dir():
        raise SystemExit(f"results 폴더가 없습니다: {repo}")
    today = (datetime.strptime(args.today, "%Y-%m-%d").replace(tzinfo=KST) if args.today
             else datetime.now(KST))
    doc = build(repo, args.days, today)
    now = datetime.now(KST)
    doc["generated_at"] = now.isoformat(timespec="seconds")
    doc["generated_at_kst"] = now.strftime("%Y-%m-%d %H:%M KST")
    doc["reference_date"] = today.strftime("%Y-%m-%d")
    last = max((m["totals"].get("last_at") or "" for m in doc["machines"].values()), default="")
    doc["last_observed_at"] = last or None
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    s = doc["summary"]
    print(f"{out} · 기기 {len(doc['machines'])} · 관측일 {s['dates_observed']} · "
          f"오늘 {s['today']['jobs']}건(어제 {s['yesterday']['jobs']}건) · 서비스 {len(doc['services'])}")
    for h, m in doc["machines"].items():
        t = m["totals"]
        print(f"  {h}: 누적 {t['jobs']}건(성공 {t['ok']}·실패 {t['failed']}·미실행 {t['other']}) · "
              f"오늘 {next((d['jobs'] for d in m['days'] if d['date'] == s['today']['date']), 0)}건 · "
              f"온라인 {m['online']}")


if __name__ == "__main__":
    main()
