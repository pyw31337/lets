#!/usr/bin/env python3
"""Build one honest, data-driven view for the LetsHub pages.

The hub used to render a hand-written service array. This builder reads the
public operational ledgers that the GitHub Actions jobs already publish and
merges them with the canonical service registry, so the page can only show
what an artifact actually supports.

Output: data/hub_view.json
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
KST = timezone(timedelta(hours=9))
REGISTRY = json.loads((ROOT / "config" / "hub_registry.json").read_text(encoding="utf-8"))


def load(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def parse_time(value):
    if not value:
        return None
    try:
        stamp = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def hours_since(value, now):
    stamp = parse_time(value)
    if not stamp:
        return None
    return round((now - stamp).total_seconds() / 3600, 2)


def first_number(mapping, keys):
    if not isinstance(mapping, dict):
        return None
    for key in keys:
        value = mapping.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return int(value)
    return None


def record_count(observation, metrics=None, service_id=None):
    counts = (observation or {}).get("counts") or {}
    value = first_number(counts, [
        "records", "vote_rows", "articles", "items", "total", "works", "people",
        "salons", "stations", "events", "documents", "bundles",
    ])
    ingested = first_number(metrics or {}, ["받은 행", "원장 확인"])
    # 뉴스보드의 counts는 기사 총량이 아니라 사건 품질 표본이라 누적 건수로 쓰지 않는다.
    if service_id == "news":
        ingested = None
    if ingested is not None and (value is None or ingested > value):
        value = ingested
    unit = "records"
    return value, unit


def snapshot_increment(service_id, history, now):
    rows = ((history.get("services") or {}).get(service_id) or {})
    dated = []
    for day, row in rows.items():
        count = row.get("count") if isinstance(row, dict) else None
        if isinstance(count, (int, float)):
            dated.append((day, int(count)))
    dated.sort()
    today = now.astimezone(KST).date().isoformat()
    dated = [row for row in dated if row[0] <= today]
    if len(dated) < 2:
        return None, None
    (prev_day, prev_count), (last_day, last_count) = dated[-2], dated[-1]
    return last_count - prev_count, f"{prev_day} → {last_day}"


def load_ledger_history(path):
    """data_ledger/history.jsonl — 하루 한 줄씩 쌓이는 서비스별 실측 원장."""
    rows = []
    try:
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    except FileNotFoundError:
        pass
    return rows


ADMIN_HISTORY_SOURCES = {
    # 관리 원장(admin-kit)을 돌리는 저장소 — data/admin/history.json 이 하루 한 점씩 쌓인다.
    "cctv": "cctv",          # 2026-12-11 scripts/admin_history.py — 카메라·활성·좌표 일별 원장
    "cart": "cart",
    "insu": "insu",
    "asset": "asset",
    "law": "law",
    "meat": "meat",
    "pick": "pick",
    "metro": "metro",
}
CACHE = DATA / "hub" / "service_series.json"
SERIES_KEYS = ("records", "documents", "precedents", "catalog", "disclosures", "prices", "profiles", "stations")
METRIC_LABELS = {
    "cctv": "CCTV 카메라", "cart": "카탈로그 상품", "insu": "보험 문서", "asset": "관측 원장",
    "law": "판례·법령 색인", "meat": "가격 원장", "pick": "프로필", "metro": "역·노선 데이터",
}


def _get_json(url, timeout=8):
    request = Request(url, headers={"User-Agent": "LetsHubBuild/1.0", "Accept": "application/json"})
    with urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def _kst_day(iso):
    try:
        stamp = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None
    return stamp.astimezone(KST).date().isoformat()


def service_series(cache, now, days=14):
    """각 서비스 관리 원장(data/admin/history.json)에서 대표 KPI의 일별 누적·증가량을 만든다.

    네트워크가 막히면 직전에 성공한 캐시(data/hub/service_series.json)를 그대로 쓴다.
    대표 KPI는 서비스의 첫 KPI(가장 큰 누적 데이터)를 쓴다. 값이 없는 날은 만들지 않는다.
    """
    previous = (cache or {}).get("services") or {}
    result = {}
    failures = 0
    for service_id, repo in ADMIN_HISTORY_SOURCES.items():
        if failures >= 3:      # 네트워크가 막힌 회차에는 나머지를 건너뛰고 캐시를 쓴다
            result[service_id] = previous.get(service_id) or {"metric": METRIC_LABELS.get(service_id), "unit": "건", "points": []}
            continue
        base = f"https://pyw31337.github.io/{repo}/data/admin"
        metric = None
        points = []
        try:
            status = _get_json(base + "/status.json")
            history = _get_json(base + "/history.json")
            kpis = [k for k in (status.get("kpis") or []) if isinstance(k.get("value"), (int, float))]
            key = kpis[0]["key"] if kpis else None
            # 지표 이름은 서비스가 자기 관리 화면에 쓰는 라벨을 그대로 쓴다(허브가 이름을 지어내지 않는다).
            metric = (kpis[0].get("label") if kpis else None) or METRIC_LABELS.get(service_id)
            unit = (kpis[0].get("unit") if kpis else None) or "건"
            by_day = {}
            for row in history.get("points") or []:
                value = (row.get("kpis") or {}).get(key) if key else None
                day = _kst_day(row.get("built_at")) or row.get("date")
                if isinstance(value, (int, float)) and day and day <= now.astimezone(KST).date().isoformat():
                    by_day[day] = int(value)
            days_sorted = sorted(by_day)[-days:]
            for index, day in enumerate(days_sorted):
                points.append({
                    "date": day,
                    "count": by_day[day],
                    "delta": None if index == 0 else by_day[day] - by_day[days_sorted[index - 1]],
                    **({} if index == 0 else {"gap_days": max(1, (datetime.fromisoformat(day) - datetime.fromisoformat(days_sorted[index - 1])).days)}),
                })
        except Exception:  # noqa: BLE001 — 원격 실패는 캐시로 대체한다
            points = []
            failures += 1
        if len(points) < 2:
            fallback = previous.get(service_id) or {}
            points = fallback.get("points") or []
            metric = metric or fallback.get("metric")
        result[service_id] = {
            "metric": metric,
            "unit": "건",
            "source": f"https://github.com/pyw31337/{repo}/blob/main/data/admin/history.json",
            "points": points,
        }
    payload = {"schema": "lets_service_series_v1", "generated_at": now.astimezone(KST).isoformat(), "services": result}
    try:
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        CACHE.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    except OSError:
        pass
    return result


def daily_series(service_id, snapshot_history, ledger_rows, now, baseline=None, days=14):
    """서비스별 일자별(KST) 누적 건수와 일일 증가량.

    원천: observability/snapshot_history.json(관측 스냅샷) + data_ledger/history.jsonl(일일 원장).
    같은 날짜에 두 원천이 있으면 더 나중 관측(원장)을 쓴다. 값이 없는 날은 만들지 않는다.
    스냅샷은 서비스마다 다른 지표(증분·부분 표본)를 records 자리에 넣은 날이 있어,
    현재 누적 기록(baseline)과 자릿수가 맞는(0.5~2배) 관측만 같은 지표로 본다.
    """
    counts = {}
    rows = ((snapshot_history.get("services") or {}).get(service_id) or {})
    keep = (lambda v: True) if not isinstance(baseline, (int, float)) or baseline <= 0 else (
        lambda v: 0.5 <= v / baseline <= 2.0)
    for day, row in rows.items():
        count = row.get("count") if isinstance(row, dict) else None
        if isinstance(count, (int, float)) and keep(count):
            counts[str(day)] = int(count)
    for row in ledger_rows:
        service = ((row.get("services") or {}).get(service_id) or {})
        count = service.get("count") if isinstance(service, dict) else None
        at = row.get("at")
        if isinstance(count, (int, float)) and at:
            counts[str(at)[:10]] = int(count)
    today = now.astimezone(KST).date().isoformat()
    dates = sorted(day for day in counts if day <= today)[-days:]
    if not dates:
        return None
    points = []
    previous = None
    previous_day = None
    for day in dates:
        count = counts[day]
        point = {"date": day, "count": count, "delta": None if previous is None else count - previous}
        if previous_day:
            gap = (datetime.fromisoformat(day) - datetime.fromisoformat(previous_day)).days
            point["gap_days"] = gap
        points.append(point)
        previous = count
        previous_day = day
    return {"unit": "records", "points": points}


def stage_rows(observation):
    stages = (observation or {}).get("stages") or {}
    rows = []
    for key, label in (("collect", "수집"), ("analyze", "분석"), ("quality", "품질"), ("publish", "게시")):
        stage = stages.get(key)
        if not isinstance(stage, dict):
            rows.append({"id": key, "label": label, "status": "not_started", "ok": None, "note": None})
            continue
        note = None
        if isinstance(stage.get("ok"), (int, float)):
            note = f"{int(stage['ok']):,}건"
        if key == "quality" and stage.get("quality_issue_count") is not None:
            note = f"경고 {int(stage['quality_issue_count']):,}건"
        if key == "analyze" and stage.get("detail"):
            note = str(stage["detail"])[:60]
        rows.append({
            "id": key,
            "label": label,
            "status": stage.get("status") or "unknown",
            "ok": stage.get("ok") if isinstance(stage.get("ok"), (int, float)) else None,
            "note": note,
        })
    return rows


def build_evidence(service, live, volume, snapshot_delta, snapshot_basis, metrics=None):
    observation = (live or {}).get("observability") or {}
    count, unit = record_count(observation, metrics, service.get("id"))
    if count is None and volume.get("snapshot") is not None:
        count, unit = int(volume["snapshot"]), volume.get("snapshot_unit") or "records"
    increment = None
    increment_basis = None
    if isinstance(volume.get("today"), (int, float)):
        increment = int(volume["today"])
        increment_basis = "오늘 관측 증분(collection_pulse)"
    elif isinstance((observation.get("counts") or {}).get("increment"), (int, float)):
        increment = int(observation["counts"]["increment"])
        increment_basis = "수집기가 보고한 증분(observability)"
    elif snapshot_delta is not None:
        increment = int(snapshot_delta)
        increment_basis = f"일별 원장 차이({snapshot_basis})"
    evidence = []
    if count is not None:
        evidence.append({"label": "누적 기록", "value": f"{count:,}건"})
    if increment is not None:
        evidence.append({"label": "증분", "value": f"{increment:+,}건", "note": increment_basis})
    stages = stage_rows(observation)
    for stage in stages:
        if stage["status"] in {"not_started", "unknown", "skipped"}:
            continue
        evidence.append({
            "label": stage["label"],
            "value": stage["status"],
            "note": stage["note"],
        })
    run = (live or {}).get("latest_run") or {}
    if run:
        evidence.append({
            "label": "최근 실행",
            "value": run.get("name") or "—",
            "note": " · ".join(
                str(part) for part in [
                    run.get("status") if run.get("status") in {"queued", "in_progress"} else run.get("conclusion") or "결과 미확인",
                    f"{hours_since((live or {}).get('updated_at'), datetime.now(timezone.utc)) or 0:.1f}시간 전" if (live or {}).get("updated_at") else None,
                ] if part
            ),
        })
    if observation.get("observed_at"):
        evidence.append({"label": "원장 관측", "value": observation["observed_at"][:16].replace("T", " ") + "Z"})
    if (live or {}).get("open_issues"):
        evidence.append({"label": "열린 이슈", "value": f"{live['open_issues']}건"})
    broken = ((live or {}).get("workflows_summary") or {}).get("broken_count")
    if broken:
        evidence.append({"label": "깨진 워크플로", "value": f"{broken}개"})
    for key, value in (metrics or {}).items():
        if key in {"식별자 없음", "중복 식별자", "받은 행"}:
            continue
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            evidence.append({"label": key, "value": f"{int(value):,}"})
        elif isinstance(value, str) and len(evidence) < 12:
            evidence.append({"label": key, "value": value[:40]})
    return evidence, count, unit, increment, increment_basis, stages


def main() -> int:
    now = datetime.now(timezone.utc)
    live_doc = load(DATA / "live_operations.json", {})
    live_by_id = {row.get("id"): row for row in live_doc.get("services", []) if row.get("id")}
    pulse = load(DATA / "collection_pulse.json", {})
    volumes = pulse.get("service_volumes") or {}
    history = load(DATA / "observability" / "snapshot_history.json", {})
    master = load(DATA / "master_ecosystem_pulse.json", {})
    evidence_doc = load(DATA / "service_evidence.json", {})
    remediation = load(DATA / "observability" / "remediation_history.json", {})
    ledger_rows = load_ledger_history(DATA / "data_ledger" / "history.jsonl")
    admin_series_cache = load(CACHE, {})
    admin_series = service_series(admin_series_cache, now)

    services = []
    for entry in REGISTRY.get("services", []):
        sid = entry["id"]
        live = live_by_id.get(sid) or {}
        observation = live.get("observability") or {}
        metrics = ((evidence_doc.get("services") or {}).get(sid) or {}).get("metrics") or {}
        volume = volumes.get(sid) or {}
        snapshot_delta, snapshot_basis = snapshot_increment(sid, history, now)
        kind = entry.get("kind") or "collector"
        evidence, count, unit, increment, increment_basis, stages = build_evidence(
            entry, live, volume, snapshot_delta, snapshot_basis, metrics
        )
        series = None
        if kind not in {"static", "paused"}:
            admin = (admin_series or {}).get(sid) or {}
            admin_points = admin.get("points") or []
            if len(admin_points) >= 2:
                # 서비스 관리 원장(admin-kit)의 대표 누적 KPI — 그 지표 이름을 함께 내려보낸다.
                series = {"unit": admin.get("unit") or "건", "metric": admin.get("metric"),
                          "source": admin.get("source"), "points": admin_points}
            else:
                # 같은 지표(누적 기록)와 자릿수가 맞는 관측만 일별 추이로 쓴다.
                series = daily_series(sid, history, ledger_rows, now, baseline=count)
            if series and len(series["points"]) >= 2:
                last = series["points"][-1]
                # 서비스 관리 원장의 대표 KPI는 행에 표시하는 누적 기록과 다른 지표일 수 있다.
                # 그때는 증분을 가져오지 않고, 차트 안에서만 그 지표의 증가량을 보여 준다.
                same_metric = series.get("metric") is None or (
                    isinstance(count, (int, float)) and count > 0 and 0.98 <= last["count"] / count <= 1.02)
                if last["delta"] is not None and same_metric:
                    # §20 — 화면의 증분은 전일(KST) 대비 단일 기준으로 보여 준다.
                    increment = last["delta"]
                    consecutive = last.get("gap_days") == 1
                    increment_basis = f"{'전일 대비' if consecutive else '직전 관측 대비'} {series['points'][-2]['date'][5:]} → {last['date'][5:]}"
                    evidence = [r for r in evidence if r.get("label") != "증분"]
                    evidence.insert(min(1, len(evidence)), {
                        "label": "증분",
                        "value": f"{increment:+,}건",
                        "note": increment_basis,
                    })
        base_status = live.get("status")
        attention = False
        if kind == "paused":
            state, label = "paused", entry.get("state_label") or "잠정 보류"
        elif kind == "static":
            state, label = "static", entry.get("state_label") or "정적 서비스(수집 없음)"
        elif kind == "manual":
            state, label = "manual", entry.get("state_label") or "수동 수집"
            attention = base_status == "degraded"
        elif base_status == "healthy":
            state, label = "healthy", live.get("label") or "정상"
        elif base_status == "blocked":
            state, label, attention = "blocked", live.get("label") or "차단", True
        elif base_status == "degraded":
            state, label, attention = "attention", live.get("label") or "주의", True
        else:
            state, label = "unknown", "관측 없음"
        if kind == "experimental" and state == "healthy":
            state, label = "experimental", entry.get("state_label") or "실험 파이프라인"
        if kind in {"static", "paused"}:
            increment = None
            increment_basis = None
            evidence = [row for row in evidence if row.get("label") != "증분"]

        run = live.get("latest_run") or {}
        run_url = run.get("url") or ""
        run_id = None
        if "/runs/" in run_url:
            tail = run_url.rsplit("/runs/", 1)[-1].split("/")[0]
            run_id = int(tail) if tail.isdigit() else None
        control = {
            "workflow": entry.get("primary_workflow"),
            "workflows": entry.get("workflows") or [],
            "run_id": run_id,
            "run_status": run.get("status"),
            "run_conclusion": run.get("conclusion"),
            "can_dispatch": bool(entry.get("primary_workflow")) and kind not in {"paused", "static"},
            "can_rerun": bool(run_id) and run.get("conclusion") in {"failure", "timed_out", "cancelled", "startup_failure"},
            "can_cancel": bool(run_id) and run.get("status") in {"queued", "in_progress", "waiting"},
        }

        services.append({
            "id": sid,
            "name": entry.get("name") or sid,
            "repo": entry.get("repo") or f"{REGISTRY.get('owner', 'pyw31337')}/{sid}",
            "category": entry.get("category") or "portfolio",
            "kind": kind,
            "subtitle": entry.get("subtitle") or "",
            "state": state,
            "state_label": label,
            "state_detail": entry.get("state_detail") or live.get("detail") or "",
            "attention": attention,
            "attention_reason": (live.get("detail") if attention else None),
            "count": count,
            "unit": unit,
            "increment": increment,
            "increment_basis": increment_basis,
            "series": series,
            "today": volume.get("today"),
            "yesterday": volume.get("yesterday"),
            "volume_mode": volume.get("volume_mode"),
            "observed_at": observation.get("observed_at") or volume.get("observed_at"),
            "observed_age_hours": observation.get("age_hours") if observation.get("age_hours") is not None else hours_since(observation.get("observed_at"), now),
            "last_run": {
                "name": run.get("name"),
                "status": run.get("status"),
                "conclusion": run.get("conclusion"),
                "url": run_url or None,
                "failed_steps": run.get("failed_steps") or [],
            },
            "updated_at": live.get("updated_at"),
            "age_hours": live.get("age_hours"),
            "open_issues": live.get("open_issues"),
            "broken_workflows": ((live.get("workflows_summary") or {}).get("broken") or []),
            "stages": stages,
            "evidence": evidence,
            "evidence_status": "observed" if observation.get("status") == "observed" else ("workflow_only" if live else "none"),
            "observability_url": observation.get("url"),
            "site": entry.get("site"),
            "admin": entry.get("admin"),
            "actions_url": f"https://github.com/{entry.get('repo')}/actions",
            "data_note": entry.get("data_note"),
            "control": control,
        })

    counts = {state: 0 for state in ("healthy", "attention", "blocked", "paused", "static", "manual", "experimental", "unknown")}
    for svc in services:
        counts[svc["state"]] = counts.get(svc["state"], 0) + 1
    tracked = [svc for svc in services if svc["kind"] in {"collector", "private", "experimental", "manual"}]
    attention = [svc for svc in services if svc["attention"]]
    overall = pulse.get("overall") or {}
    generated = now.astimezone(KST).isoformat()
    live_generated = live_doc.get("generated_at")
    live_age_min = None
    parsed_live = parse_time(live_generated)
    if parsed_live:
        live_age_min = round((now - parsed_live).total_seconds() / 60)

    master_summary = master.get("summary") or {}
    tracked_kinds = {"collector", "private", "experimental", "manual"}
    tracked_services = [svc for svc in services if svc.get("kind") in tracked_kinds]
    reported_services = [svc for svc in tracked_services if isinstance(svc.get("count"), (int, float))]
    reported_total = sum(svc["count"] for svc in reported_services)
    verified = master_summary.get("total_verified_records")
    master_status = master_summary.get("status") or "EVIDENCE_REQUIRED"
    evidence_required = (not master.get("generated_at") and not master.get("last_updated")) or verified in (0, None)
    if evidence_required:
        master_status = "EVIDENCE_REQUIRED"

    output = {
        "schema": "lets_hub_view_v1",
        "generated_at": generated,
        "sources": {
            "live_operations": live_generated,
            "live_operations_age_minutes": live_age_min,
            "collection_pulse": pulse.get("generated_at"),
            "master_pulse": master.get("last_updated"),
            "service_evidence": evidence_doc.get("generatedAt"),
        },
        "summary": {
            "services_total": len(services),
            "tracked_total": len(tracked),
            "counts": counts,
            "attention_count": len(attention),
            "attention_ids": [svc["id"] for svc in attention],
            "today_collected": overall.get("today_collected"),
            "yesterday_collected": overall.get("yesterday_collected"),
            "week_current": overall.get("week_current"),
            "week_previous": overall.get("week_previous"),
            "collectors_healthy": overall.get("collectors_healthy"),
            "collectors_total": overall.get("collectors_total"),
            "last_aggregate_at": live_generated,
            "last_aggregate_age_minutes": live_age_min,
            "aggregation_reliable": live_age_min is not None and live_age_min <= 65,
            "volume_evidence": overall.get("volume_evidence"),
        },
        "master_pulse": {
            "status": master_status,
            "evidence_required": evidence_required,
            "updated_at": master.get("last_updated"),
            "verified_records": verified,
            "today_ingested": master_summary.get("today_ingested_count"),
            "health_score": master_summary.get("ecosystem_health_score"),
            "external_vault_online": master_summary.get("external_vault_online"),
            "active_devices": master_summary.get("total_active_devices"),
            "live_reported_services": len(reported_services),
            "live_reported_records": reported_total,
            "live_services_total": len(tracked_services),
            "note": "일별 master_ecosystem_pulse가 0이거나 생성 시각이 없으면 초록이 아니라 근거 필요(EVIDENCE_REQUIRED)로 표시합니다. 아래 '서비스 원장 보고'는 각 서비스가 지금 보고한 누적 기록의 합(중복 포함 가능)입니다.",
        },
        "trend": pulse.get("daily_trend") or [],
        "quality": pulse.get("quality") or {},
        "incidents": live_doc.get("incidents") or [],
        "warnings": live_doc.get("warnings") or [],
        "remediation": {
            "events": len(remediation.get("events") or []),
            "last_status": (remediation.get("events") or [{}])[-1].get("status") if remediation.get("events") else None,
        },
        "categories": REGISTRY.get("categories") or {},
        "services": services,
        "control": load(ROOT / "config" / "hub-control.json", {"endpoint": None, "key_required": True}),
    }
    payload = json.dumps(output, ensure_ascii=False, indent=1) + "\n"
    (DATA / "hub_view.json").write_text(payload, encoding="utf-8")
    # live-ops.yml은 data/hub/ 를 커밋하므로, 워크플로 수정 권한이 없어도 매 집계 회차에
    # 화면용 뷰가 함께 배포되도록 같은 내용을 이 경로에도 쓴다.
    (DATA / "hub" / "hub_view.json").write_text(payload, encoding="utf-8")
    print(f"hub_view.json: {len(services)} services, attention={len(attention)}, live_age={live_age_min}min")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
