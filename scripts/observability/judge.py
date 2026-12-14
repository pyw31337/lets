"""Wave 0 관측·경보 판정 코어.

네트워크를 사용하지 않는 순수 판정 로직이다. 나이 4종(data/run/publish/probe),
known_issue 만료, 경보 상태 전이를 다룬다. alerts.enabled가 False인 dry-run에서는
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
    return {"alerts_enabled": alerts_enabled, "dry_run": not alerts_enabled, "summary": summary, "entries": results}
