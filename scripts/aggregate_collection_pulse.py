#!/usr/bin/env python3
"""Create a public-safe collection pulse from observed collector events.

Configured targets and a completed workflow are not record counts. Only a
successful INGEST event with observed.count contributes to volume metrics.
Missing evidence stays null so the dashboard shows an unverified state.
"""
from __future__ import annotations

import json
import subprocess
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return timestamp if timestamp.tzinfo else None
    except ValueError:
        return None


def event_day(event: dict) -> str | None:
    moment = parse_time(event.get("completed_at") or event.get("observed_at") or event.get("started_at"))
    return moment.astimezone(KST).date().isoformat() if moment else None


def success_rate(stage: dict):
    ok, fail = stage.get("ok"), stage.get("fail")
    if isinstance(ok, (int, float)) and isinstance(fail, (int, float)) and ok + fail:
        return round(ok / (ok + fail) * 100, 1)
    return None


def stage_history(previous, services, dates, now):
    stages = ("collect", "analyze", "quality", "publish")
    history = {day: previous.get(day, {}) for day in dates}
    for service in services:
        observation = service.get("observability") or {}
        at = parse_time(observation.get("observed_at"))
        observed_stages = observation.get("stages") or {}
        if not at or at > now or not observed_stages or not service.get("id"):
            continue
        day = at.astimezone(KST).date().isoformat()
        if day not in history:
            continue
        rows = history[day]
        earlier = parse_time((rows.get(service["id"]) or {}).get("at"))
        if earlier and at < earlier:
            continue
        rows[service["id"]] = {
            "at": at.isoformat(),
            **{name: observed_stages[name].get("status") for name in stages if isinstance(observed_stages.get(name), dict)},
        }
    return history


def completed_week_comparison(service_days, dates):
    cohort = [rows for rows in service_days.values() if all(day in rows for day in dates)]
    if not cohort:
        return None, None, None, 0
    current = sum(rows[day] for rows in cohort for day in dates[7:])
    previous = sum(rows[day] for rows in cohort for day in dates[:7])
    return int(current), int(previous), round((current - previous) / previous * 100, 1) if previous else None, len(cohort)


def main() -> int:
    now = datetime.now(KST)
    live = load_json(DATA / "live_operations.json", {"services": []})
    events = load_json(DATA / "automation_runs.json", {"runs": []}).get("runs", [])
    observability = load_json(DATA / "observability" / "latest.json", {})
    inventory = load_json(DATA / "master_ecosystem_pulse.json", {})

    ingests = [
        event for event in events
        if event.get("status") == "SUCCESS"
        and str(event.get("stage", "")).upper() == "INGEST"
        and type(event.get("observed", {}).get("count")) is int
        and event["observed"]["count"] >= 0
        and event["observed"].get("unit") != "bundles"
        and (event.get("service_id") == "news" or event["observed"].get("kind") == "increment")
    ]
    dates = [(now.date() - timedelta(days=offset)).isoformat() for offset in range(14, -1, -1)]
    preceding = {date: (datetime.fromisoformat(date).date() - timedelta(days=1)).isoformat() for date in dates}
    # Observability endpoints are snapshots and may be published more than
    # once per day.  Keep the largest proven increment per service/day rather
    # than adding repeated snapshots and inflating the cockpit totals.
    volume_by_day: dict[str, float] = defaultdict(float)
    service_volume_by_day: dict[str, dict[str, float]] = defaultdict(dict)
    for event in ingests:
        day = event_day(event)
        observation = event["observed"]
        if observation.get("basis") == "snapshot_delta" and observation.get("prev_date") != preceding.get(day):
            continue
        if day in dates:
            service_id = str(event.get("service_id") or "unknown")
            count = float(event["observed"]["count"])
            service_volume_by_day[service_id][day] = max(service_volume_by_day[service_id].get(day, 0), count)
    for service_days in service_volume_by_day.values():
        for day, count in service_days.items():
            volume_by_day[day] += count

    history = [
        {"date": day, "collected": int(volume_by_day[day]) if day in volume_by_day else None,
         "evidence": "observed" if day in volume_by_day else "not_connected"}
        for day in dates[1:]
    ]
    today, yesterday = dates[-1], dates[-2]
    today_count, yesterday_count = volume_by_day.get(today), volume_by_day.get(yesterday)
    # 부분 보고 합계를 전체처럼 보이지 않게 보고 서비스 목록을 함께 남긴다.
    today_reporting = sorted(sid for sid, days in service_volume_by_day.items() if today in days)
    yesterday_reporting = sorted(sid for sid, days in service_volume_by_day.items() if yesterday in days)
    weekly, prior_week, weekly_delta, comparable_services = completed_week_comparison(service_volume_by_day, dates[:-1])

    services = live.get("services", [])
    degraded = [service for service in services if service.get("status") == "degraded"]
    alerts = [{
        "type": "FAILED" if "실패" in str(service.get("label")) else "STALE" if "신선도" in str(service.get("label")) else "NEEDS_REVIEW",
        "service_id": service.get("id"), "service": service.get("name"),
        "detail": service.get("detail"), "action": service.get("next"), "href": service.get("url"),
    } for service in degraded]
    if today_count is None or yesterday_count is None:
        alerts.append({"type": "VOLUME_NOT_CONNECTED", "service_id": "all", "service": "수집량 원장",
                       "detail": "실제 적재량 이벤트가 연결되지 않아 전일·주간 비교를 계산할 수 없습니다.",
                       "action": "수집기 완료 시 automation_runs.json에 INGEST observed.count를 기록하세요."})
    service_volumes = {}
    for service in services:
        sid = str(service.get("id") or "")
        if not sid:
            continue
        days = service_volume_by_day.get(sid, {})
        obs = service.get("observability") or {}
        counts = obs.get("counts") or {}
        snapshot_val = (
            counts.get("records") if isinstance(counts.get("records"), (int, float))
            else counts.get("vote_rows") if isinstance(counts.get("vote_rows"), (int, float))
            else counts.get("bundles") if isinstance(counts.get("bundles"), (int, float))
            else None
        )
        snapshot_unit = "bundles" if isinstance(counts.get("bundles"), (int, float)) and not isinstance(counts.get("records"), (int, float)) else "records"
        today_val = int(days[today]) if today in days else None
        yesterday_val = int(days[yesterday]) if yesterday in days else None
        volume_mode = "increment" if today_val is not None else ("snapshot_only" if snapshot_val is not None else "not_connected")
        service_volumes[sid] = {
            "today": today_val,
            "yesterday": yesterday_val,
            "snapshot": int(snapshot_val) if snapshot_val is not None else None,
            "snapshot_unit": snapshot_unit,
            "observed_at": obs.get("observed_at"),
            "volume_mode": volume_mode,
        }

    news_live = next((s for s in services if s.get("id") == "news"), {})
    news_obs = (news_live.get("observability") or {}) if news_live else {}
    news_stages = news_obs.get("stages") or observability.get("stages", {})
    news_counts = news_obs.get("counts") or observability.get("counts", {})
    old_pulse = load_json(DATA / "collection_pulse.json", {})
    stage_days = stage_history(old_pulse.get("daily_stage_evidence") or {}, services, dates[1:], now)
    obs_services = [s for s in services if (s.get("observability") or {}).get("status") == "observed"]
    quality_pass_services = [
        s for s in obs_services
        if ((s.get("observability") or {}).get("stages") or {}).get("quality", {}).get("status") == "success"
    ]

    result = {
        "schema": "collection_pulse_v2", "generated_at": now.isoformat(),
        "provenance": {
            "workflow_state": "data/live_operations.json", "run_events": "data/automation_runs.json",
            "quality": "data/observability/latest.json",
            "rule": "Configured targets and workflow completion are never treated as observed record volume.",
        },
        "overall": {
            "volume_evidence": "observed" if today_count is not None else "not_connected",
            "today_collected": int(today_count) if today_count is not None else None,
            "yesterday_collected": int(yesterday_count) if yesterday_count is not None else None,
            "volume_coverage": "not_connected" if today_count is None else ("full" if len(today_reporting) >= len(services) else "partial"),
            "today_reporting_services": today_reporting,
            "today_reporting_count": len(today_reporting),
            "yesterday_reporting_services": yesterday_reporting,
            "yesterday_reporting_count": len(yesterday_reporting),
            "delta_pct": None, "week_current": weekly, "week_previous": prior_week,
            "week_delta_pct": weekly_delta, "week_comparable_services": comparable_services,
            "collectors_healthy": sum(service.get("status") == "healthy" for service in services),
            "collectors_total": len(services), "registered_nodes": len(inventory.get("automation_devices", [])),
        },
        "daily_trend": history,
        "daily_stage_evidence": stage_days,
        "service_volumes": service_volumes,
        "quality": {
            "collect_success_pct": success_rate(news_stages.get("collect", {})),
            "analyze_success_pct": success_rate(news_stages.get("analyze", {})),
            "quality_issue_count": news_counts.get("quality_issues"),
            "observed_at": news_obs.get("observed_at") or observability.get("observed_at_kst") or observability.get("observed_at"),
            "services_observed": len(obs_services),
            "services_quality_pass": len(quality_pass_services),
            "services_total": len(services),
        },
        "services": services, "anomalies": alerts,
    }
    (DATA / "collection_pulse.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"collection pulse: {len(services)} services, volume={result['overall']['volume_evidence']}")
    # 허브 화면이 쓰는 단일 뷰를 같은 회차에 만든다(수집 원장과 표시가 어긋나지 않게).
    try:
        subprocess.run([sys.executable, str(ROOT / "scripts" / "build_hub_view.py")], check=False, timeout=120)
    except Exception as exc:
        print(f"hub_view build skipped: {exc}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
