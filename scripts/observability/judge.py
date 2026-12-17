"""Wave 0 관측·경보 판정 코어.

네트워크를 사용하지 않는 순수 판정 로직이다. 나이 4종(data/run/publish/probe),
known_issue 만료, 경보 상태 전이, 소스 단위 판정, 원장 정체 감시를 다룬다.
alerts.enabled가 켜진 live에서는 전이가 should_alert로 기록되고, 꺼진 dry-run에서는
어떤 전이도 실제 발송으로 이어지지 않고 would_notify로만 기록된다.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Mapping, Optional

SEVERITY = {"ok": 0, "suppressed": 1, "unknown": 1, "warn": 2, "critical": 3}
AGE_FIELDS = {
    "data": ("data_at", "collected_at", "observed_at"),
    "run": ("run_at", "workflow_run_at", "updated_at"),
    "publish": ("published_at", "deployed_at"),
    "probe": ("probed_at", "checked_at"),
}


def parse_timestamp(value: Any) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        parsed = value
    else:
        text = str(value).strip()
        if not text:
            return None
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        try:
            parsed = datetime.fromisoformat(text)
        except ValueError:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def age_hours(now: datetime, value: Any) -> Optional[float]:
    parsed = parse_timestamp(value)
    if parsed is None:
        return None
    return round((parse_timestamp(now) - parsed).total_seconds() / 3600, 3)


def classify_age(age: Optional[float], warn_age_hours: float, critical_age_hours: float) -> str:
    if age is None:
        return "unknown"
    if age >= critical_age_hours:
        return "critical"
    if age >= warn_age_hours:
        return "warn"
    return "ok"


def compute_ages(observation: Mapping[str, Any], now: datetime) -> dict[str, Optional[float]]:
    ages: dict[str, Optional[float]] = {}
    for kind, fields in AGE_FIELDS.items():
        value = next((observation.get(f) for f in fields if observation.get(f)), None)
        ages[kind] = age_hours(now, value)
    return ages


def known_issue_state(entry: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    issue = entry.get("known_issue")
    if not issue:
        return {"present": False, "active": False, "expired": False, "reason": None, "expires_at": None}
    expires_at = issue.get("expires_at")
    expiry = parse_timestamp(expires_at)
    expired = expiry is not None and parse_timestamp(now) >= expiry
    return {
        "present": True,
        "active": not expired,
        "expired": expired,
        "reason": issue.get("reason"),
        "expires_at": expires_at,
    }


def alert_transition(previous: Optional[str], current: str, alerts_enabled: bool = False) -> dict[str, Any]:
    changed = previous is not None and previous != current
    escalated = changed and SEVERITY.get(current, 1) > SEVERITY.get(previous, 1)
    recovered = changed and current == "ok" and previous in ("warn", "critical")
    would_notify = bool(changed and (current in ("warn", "critical") or recovered))
    should_alert = bool(alerts_enabled and would_notify)
    if should_alert:
        action = "notify_recovery" if recovered else "notify"
    elif would_notify:
        action = "would_notify_recovery" if recovered else "would_notify"
    else:
        action = "none"
    return {
        "from": previous,
        "to": current,
        "changed": changed,
        "escalated": escalated,
        "recovered": recovered,
        "alerts_enabled": bool(alerts_enabled),
        "dry_run": not alerts_enabled,
        "would_notify": would_notify,
        "should_alert": should_alert,
        "action": action,
    }


def _worst(states: list[str]) -> str:
    return max(states, key=lambda state: SEVERITY.get(state, 1)) if states else "unknown"


def _source_rows(sources):
    if isinstance(sources, Mapping):
        return [{"id": key, **(value or {})} if isinstance(value, Mapping) else {"id": key, "data_at": value} for key, value in sources.items()]
    if isinstance(sources, (list, tuple)):
        return [row for row in sources if isinstance(row, Mapping)]
    return []


def judge_sources(sources, now, warn_age_hours, critical_age_hours):
    """소스 단위 판정: 집계가 신선해도 개별 소스가 낡았으면 드러낸다."""
    results = []
    for row in _source_rows(sources):
        source_id = row.get("id") or row.get("source_id") or row.get("name")
        stamp = next((row.get(f) for f in AGE_FIELDS["data"] + ("latest_at", "last_seen_at") if row.get(f)), None)
        age = age_hours(now, stamp)
        status = classify_age(age, warn_age_hours, critical_age_hours)
        reasons = []
        if age is None:
            reasons.append("source_timestamp_missing")
        elif status in ("warn", "critical"):
            reasons.append(f"source_age_{status}")
        if row.get("ok") is False or row.get("status") in ("failed", "error"):
            status = _worst([status, "warn"])
            reasons.append("source_failed")
        results.append({"id": source_id, "name": row.get("name"), "status": status, "age_hours": age, "data_at": stamp, "reasons": reasons})
    summary = {state: 0 for state in SEVERITY}
    for result in results:
        summary[result["status"]] = summary.get(result["status"], 0) + 1
    summary["total"] = len(results)
    return {"status": _worst([r["status"] for r in results]) if results else "unknown", "summary": summary, "sources": results}


def ledger_stagnation(previous, now, source_generated_at=None, warn_age_hours=6, critical_age_hours=24, previous_state=None, alerts_enabled=False):
    """원장 정체 감시: 이전 원장 나이와 소스 생성 시각 동결을 함께 본다."""
    previous = previous or {}
    previous_generated_at = previous.get("generated_at")
    previous_age = age_hours(now, previous_generated_at)
    source_age = age_hours(now, source_generated_at)
    source_unchanged = bool(source_generated_at and previous.get("source_pulse_generated_at") == source_generated_at)
    reasons = []
    if previous_age is None:
        status = "unknown"
        reasons.append("ledger_previous_missing")
    else:
        status = classify_age(previous_age, warn_age_hours, critical_age_hours)
        if status in ("warn", "critical"):
            reasons.append(f"ledger_age_{status}")
    if source_unchanged and source_age is not None:
        source_status = classify_age(source_age, warn_age_hours, critical_age_hours)
        if source_status in ("warn", "critical"):
            reasons.append("ledger_source_unchanged")
            status = _worst([status, source_status])
    if source_generated_at is None:
        reasons.append("ledger_source_timestamp_missing")
        if status == "ok":
            status = "unknown"
    return {"status": status, "reasons": reasons, "previous_generated_at": previous_generated_at, "previous_age_hours": previous_age, "source_generated_at": source_generated_at, "source_age_hours": source_age, "source_unchanged": source_unchanged, "warn_age_hours": warn_age_hours, "critical_age_hours": critical_age_hours, "alert": alert_transition(previous_state, status, alerts_enabled)}


def judge_entry(entry, observation=None, now=None, previous_state=None, alerts_enabled=False):
    observation = observation or {}
    now = parse_timestamp(now) or datetime.now(timezone.utc)
    warn = float(entry.get("warn_age_hours", 36))
    critical = float(entry.get("critical_age_hours", 72))
    ages = compute_ages(observation, now)
    age_states = {kind: classify_age(age, warn, critical) for kind, age in ages.items()}
    reasons: list[str] = []
    present_states = [age_states[k] for k, age in ages.items() if age is not None]
    if ages["data"] is None:
        reasons.append("data_timestamp_missing")
        underlying = _worst(present_states + ["unknown"])
    else:
        underlying = _worst(present_states)
    for kind, state in age_states.items():
        if ages[kind] is not None and state in ("warn", "critical"):
            reasons.append(f"{kind}_age_{state}")
    probes = observation.get("probes") or {}
    for side in ("raw", "live"):
        probe = probes.get(side)
        if not probe or probe.get("skipped"):
            continue
        if probe.get("rate_limited") or probe.get("status") == 429:
            reasons.append(f"probe_rate_limited:{side}")
            underlying = _worst([underlying, "unknown"]) if underlying == "ok" else underlying
        elif not probe.get("ok"):
            reasons.append(f"probe_failed:{side}")
            underlying = _worst([underlying, "warn"])
    source_judgment = judge_sources(observation.get("sources"), now, warn, critical)
    if source_judgment["sources"]:
        for source in source_judgment["sources"]:
            for reason in source["reasons"]:
                reasons.append(f"{reason}:{source['id']}")
        if source_judgment["status"] != "ok":
            underlying = _worst([underlying, source_judgment["status"]])
    issue = known_issue_state(entry, now)
    if issue["expired"]:
        reasons.append("known_issue_expired")
        underlying = _worst([underlying, "warn"])
    if issue["active"] and underlying in ("warn", "critical", "unknown"):
        status = "suppressed"
        reasons.append("known_issue_active")
    else:
        status = underlying
    return {
        "id": entry.get("id"),
        "name": entry.get("name"),
        "status": status,
        "underlying_status": underlying,
        "reasons": reasons,
        "ages_hours": ages,
        "age_states": age_states,
        "warn_age_hours": warn,
        "critical_age_hours": critical,
        "known_issue": issue,
        "probes": probes,
        "sources": source_judgment["sources"],
        "source_summary": source_judgment["summary"],
        "source_status": source_judgment["status"] if source_judgment["sources"] else None,
        "alert": alert_transition(previous_state, status, alerts_enabled),
    }


def judge_all(registry, observations=None, now=None, previous_states=None):
    observations = observations or {}
    previous_states = previous_states or {}
    alerts_enabled = bool((registry.get("alerts") or {}).get("enabled", False))
    entries = registry.get("entries") or []
    results = [
        judge_entry(e, observations.get(e.get("id"), {}), now, previous_states.get(e.get("id")), alerts_enabled)
        for e in entries
    ]
    summary = {state: 0 for state in SEVERITY}
    for result in results:
        summary[result["status"]] = summary.get(result["status"], 0) + 1
    summary["total"] = len(results)
    summary["would_notify"] = sum(1 for r in results if r["alert"]["would_notify"])
    summary["should_alert"] = sum(1 for r in results if r["alert"]["should_alert"])
    summary["sources_total"] = sum(r["source_summary"]["total"] for r in results)
    summary["sources_stale"] = sum(r["source_summary"].get("warn", 0) + r["source_summary"].get("critical", 0) for r in results)
    return {"alerts_enabled": alerts_enabled, "dry_run": not alerts_enabled, "summary": summary, "entries": results}
