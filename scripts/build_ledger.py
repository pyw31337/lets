"""Wave 0 SLA 원장 생성.

config/sla_registry.json(21개 항목)과 집계 결과 data/collection_pulse.json을
결합하고 raw↔라이브 쌍 프로브를 한 번씩 실행해
 data/observability/sla_ledger.json을 만든다. alerts.enabled가 켜지면
상태 전이가 should_alert로 기록되고, 원장 정체 감시 결과를 ledger_watch에 남긴다.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "observability"))

import judge  # noqa: E402
import probes  # noqa: E402


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def observations_from_pulse(pulse):
    observations = {}
    for service in pulse.get("services") or []:
        observability = service.get("observability") or {}
        stages = observability.get("stages") or {}
        publish = stages.get("publish") or {}
        observations[service.get("id")] = {
            "data_at": observability.get("observed_at") or service.get("updated_at"),
            "run_at": service.get("updated_at"),
            "published_at": publish.get("published_at"),
            "pulse_status": service.get("status"),
            "sources": observability.get("sources") or service.get("sources"),
        }
    generated_at = pulse.get("generated_at")
    observations["lets"] = {"data_at": generated_at, "run_at": generated_at, "published_at": generated_at}
    return observations


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Build the Wave 0 SLA ledger")
    parser.add_argument("--registry", default=str(ROOT / "config" / "sla_registry.json"))
    parser.add_argument("--pulse", default=str(ROOT / "data" / "collection_pulse.json"))
    parser.add_argument("--output", default=str(ROOT / "data" / "observability" / "sla_ledger.json"))
    parser.add_argument("--no-probe", action="store_true", help="skip raw/live probes")
    parser.add_argument("--probe-timeout", type=float, default=5.0)
    args = parser.parse_args(argv)
    registry = load_json(Path(args.registry), {})
    entries = registry.get("entries") or []
    ids = [entry.get("id") for entry in entries]
    if len(entries) != 21 or len(set(ids)) != len(ids):
        raise SystemExit(f"sla_registry must contain 21 unique entries, got {len(entries)}")
    pulse = load_json(Path(args.pulse), {})
    observations = observations_from_pulse(pulse)
    now = datetime.now(timezone.utc)
    if not args.no_probe:
        pair_results = probes.probe_all(entries, timeout=args.probe_timeout)
        for entry_id, pair in pair_results.items():
            observation = observations.setdefault(entry_id, {})
            observation["probes"] = {"raw": pair["raw"], "live": pair["live"]}
            observation["probed_at"] = pair["checked_at"]
    output_path = Path(args.output)
    previous = load_json(output_path, {})
    previous_states = {e.get("id"): e.get("status") for e in previous.get("entries") or []}
    judged = judge.judge_all(registry, observations, now=now, previous_states=previous_states)
    previous_watch = previous.get("ledger_watch") or {}
    ledger_watch = judge.ledger_stagnation(previous, now, source_generated_at=pulse.get("generated_at"), previous_state=previous_watch.get("status"), alerts_enabled=judged["alerts_enabled"])
    if ledger_watch["alert"]["should_alert"]:
        judged["summary"]["should_alert"] = judged["summary"].get("should_alert", 0) + 1
    judged["summary"]["ledger_status"] = ledger_watch["status"]
    ledger = {
        "schema": "lets_sla_ledger_v1",
        "wave": 0,
        "generated_at": now.isoformat(),
        "alerts": registry.get("alerts") or {"enabled": False, "mode": "dry-run"},
        "alerts_enabled": judged["alerts_enabled"],
        "dry_run": judged["dry_run"],
        "source_pulse_generated_at": pulse.get("generated_at"),
        "ledger_watch": ledger_watch,
        "summary": judged["summary"],
        "entries": judged["entries"],
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {output_path} entries={len(entries)} dry_run={ledger['dry_run']} summary={ledger['summary']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
