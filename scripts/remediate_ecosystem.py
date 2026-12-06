#!/usr/bin/env python3
"""Bounded cross-repository auto-remediation for stalled/cancelled/failed workflows."""
from __future__ import annotations

import argparse
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
OWNER = "pyw31337"
HISTORY_PATH = ROOT / "data/observability/remediation_history.json"
LIVE_PATH = ROOT / "data/live_operations.json"
COOLDOWN_HOURS = 4
MAX_ACTIONS_PER_CYCLE = 6
NON_REMEDIATE_WORKFLOWS = {
    "Quality supervisor",
    "Web quality",
    "Pipeline quality",
    "Deploy site to Pages",
    "pages-build-deployment",
    "Publish to GitHub Pages",
}


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def gh_post(path: str, token: str, body: dict | None = None) -> tuple[int, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "letshub-ecosystem-remediator",
        "Authorization": f"Bearer {token}",
    }
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")
    req = Request(f"https://api.github.com{path}", data=data, headers=headers, method="POST")
    try:
        with urlopen(req, timeout=15) as resp:
            return resp.status, ""
    except HTTPError as e:
        return e.code, e.read().decode("utf-8", "ignore")[:200]
    except URLError as e:
        return 0, str(e)


def select_candidates(live: dict, history: dict, now: datetime) -> list[dict]:
    last_attempts = history.get("last_attempts") or {}
    cutoff = now - timedelta(hours=COOLDOWN_HOURS)
    candidates = []
    for svc in live.get("services", []):
        repo = svc.get("id")
        if not repo or "actions_source" in svc:
            continue
        broken = (svc.get("workflows_summary") or {}).get("broken") or []
        for bw in broken:
            if bw.get("active_now"):
                continue
            wname = bw.get("name")
            wf_id = bw.get("workflow_id")
            if not wname or not wf_id or wname in NON_REMEDIATE_WORKFLOWS:
                continue
            key = f"{repo}:{wname}"
            prev_dt = parse_iso((last_attempts.get(key) or {}).get("at"))
            if prev_dt and prev_dt > cutoff:
                continue
            concl = bw.get("conclusion")
            attempt = int(bw.get("run_attempt") or 1)
            action_kind = "workflow_dispatch"
            if concl in {"failure", "timed_out"} and attempt < 2:
                run_dt = parse_iso(bw.get("created_at"))
                if run_dt and (now - run_dt) <= timedelta(hours=24):
                    action_kind = "rerun_failed_jobs"
            candidates.append({
                "key": key,
                "repo": repo,
                "workflow_id": wf_id,
                "workflow_name": wname,
                "run_id": bw.get("run_id"),
                "reason": "schedule_cancelled" if concl == "cancelled" else concl,
                "action": action_kind,
                "url": bw.get("url"),
            })
            if len(candidates) >= MAX_ACTIONS_PER_CYCLE:
                return candidates
    return candidates


def remediate(apply: bool = False, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    live = load_json(LIVE_PATH, {"services": []})
    history = load_json(HISTORY_PATH, {"last_attempts": {}, "events": []})
    history.setdefault("last_attempts", {})
    history.setdefault("events", [])

    candidates = select_candidates(live, history, now)
    token = os.environ.get("LETS_REMEDIATION_TOKEN", "")
    results = []

    for c in candidates:
        repo = c["repo"]
        status = "dry_run"
        detail = ""
        if apply:
            if not token:
                status = "skipped_no_token"
            else:
                if c["action"] == "rerun_failed_jobs" and c.get("run_id"):
                    code, err = gh_post(f"/repos/{OWNER}/{repo}/actions/runs/{c['run_id']}/rerun-failed-jobs", token)
                    if code in {201, 204}:
                        status = "triggered"
                    elif code in {403, 404}:
                        status = "requires_pat_token"
                        detail = f"HTTP {code}: 타 저장소 Actions 재실행 권한이 없는 토큰 (LETS_REMEDIATION_TOKEN 필요)"
                    else:
                        code2, err2 = gh_post(f"/repos/{OWNER}/{repo}/actions/workflows/{c['workflow_id']}/dispatches", token, {"ref": "main"})
                        status = "triggered" if code2 in {201, 204} else ("requires_pat_token" if code2 in {403, 404} else "failed")
                        detail = "" if status == "triggered" else f"HTTP {code2}: {err2}"
                else:
                    code, err = gh_post(f"/repos/{OWNER}/{repo}/actions/workflows/{c['workflow_id']}/dispatches", token, {"ref": "main"})
                    if code in {201, 204}:
                        status = "triggered"
                    elif code in {403, 404}:
                        status = "requires_pat_token"
                        detail = f"HTTP {code}: 타 저장소 workflow_dispatch 권한이 없는 토큰 (LETS_REMEDIATION_TOKEN 필요)"
                    else:
                        status = "failed"
                        detail = f"HTTP {code}: {err}"

        entry = {
            "at": now.isoformat(),
            **c,
            "status": status,
            **({"detail": detail} if detail else {}),
        }
        results.append(entry)
        if apply and status in {"triggered", "requires_pat_token", "failed"}:
            history["last_attempts"][c["key"]] = {"at": now.isoformat(), "status": status, "action": c["action"]}
            history["events"].append(entry)

    history["events"] = history["events"][-100:]
    history["updated_at"] = now.isoformat()
    if apply:
        HISTORY_PATH.write_text(json.dumps(history, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    summary = {
        "checked_at": now.isoformat(),
        "apply": apply,
        "candidates": len(candidates),
        "triggered": sum(1 for r in results if r["status"] == "triggered"),
        "requires_pat_token": sum(1 for r in results if r["status"] == "requires_pat_token"),
        "results": results,
    }
    print(json.dumps(summary, ensure_ascii=False))
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="LetsHub bounded workflow auto-remediator")
    parser.add_argument("--apply", action="store_true", help="Execute API reruns/dispatches")
    args = parser.parse_args()
    remediate(apply=args.apply)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
