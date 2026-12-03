#!/usr/bin/env python3
"""Enforce 30-day TTL retention on LetsHub automation run & snapshot ledgers."""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
TTL_DAYS = 30
MAX_RUNS = 2000


def _parse_iso(ts: object) -> datetime | None:
    if not isinstance(ts, str) or not ts:
        return None
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def main() -> int:
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(days=TTL_DAYS)
    cutoff_day = cutoff.date().isoformat()
    trimmed = 0

    runs_path = DATA / "automation_runs.json"
    if runs_path.exists():
        doc = json.loads(runs_path.read_text(encoding="utf-8"))
        runs = doc.get("runs") or []
        kept = [
            r for r in runs
            if (_parse_iso(r.get("completed_at") or r.get("observed_at")) or now) >= cutoff
        ][-MAX_RUNS:]
        if len(kept) < len(runs):
            trimmed += len(runs) - len(kept)
            doc["runs"] = kept
            runs_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    snap_path = DATA / "observability" / "snapshot_history.json"
    if snap_path.exists():
        snap = json.loads(snap_path.read_text(encoding="utf-8"))
        changed = False
        services = snap.get("services") or snap
        if isinstance(services, dict):
            for sid, day_map in services.items():
                if not isinstance(day_map, dict):
                    continue
                old_keys = [d for d in day_map if isinstance(d, str) and len(d) == 10 and d < cutoff_day]
                for k in old_keys:
                    day_map.pop(k, None)
                    trimmed += 1
                    changed = True
        if changed:
            snap_path.write_text(json.dumps(snap, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"[lets-ttl] Done (trimmed={trimmed}, ttl_days={TTL_DAYS}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
