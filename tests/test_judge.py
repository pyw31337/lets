import json
import sys
import unittest
import urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "observability"))

import judge  # noqa: E402
import probes  # noqa: E402

NOW = datetime(2026, 12, 14, tzinfo=timezone.utc)
ENTRY = {"id": "demo", "name": "데모", "warn_age_hours": 36, "critical_age_hours": 72, "known_issue": None}


def iso(hours_ago):
    return (NOW - timedelta(hours=hours_ago)).isoformat()


class JudgeTest(unittest.TestCase):
    def test_four_age_kinds(self):
        ages = judge.compute_ages({"data_at": iso(1), "run_at": iso(2), "published_at": iso(3), "probed_at": iso(0)}, NOW)
        self.assertEqual(ages, {"data": 1.0, "run": 2.0, "publish": 3.0, "probe": 0.0})

    def test_age_classification_boundaries(self):
        self.assertEqual(judge.classify_age(35.9, 36, 72), "ok")
        self.assertEqual(judge.classify_age(36, 36, 72), "warn")
        self.assertEqual(judge.classify_age(72, 36, 72), "critical")
        self.assertEqual(judge.classify_age(None, 36, 72), "unknown")

    def test_fresh_entry_is_ok(self):
        result = judge.judge_entry(ENTRY, {"data_at": iso(1), "run_at": iso(1)}, NOW)
        self.assertEqual(result["status"], "ok")

    def test_stale_entry_is_critical(self):
        result = judge.judge_entry(ENTRY, {"data_at": iso(100)}, NOW, previous_state="ok")
        self.assertEqual(result["status"], "critical")
        self.assertIn("data_age_critical", result["reasons"])
        self.assertEqual(result["alert"]["action"], "would_notify")
        self.assertFalse(result["alert"]["should_alert"])

    def test_known_issue_active_suppresses(self):
        entry = dict(ENTRY, known_issue={"reason": "보류", "expires_at": iso(-24)})
        result = judge.judge_entry(entry, {"data_at": iso(100)}, NOW)
        self.assertEqual(result["status"], "suppressed")
        self.assertEqual(result["underlying_status"], "critical")

    def test_known_issue_expired_escalates(self):
        entry = dict(ENTRY, known_issue={"reason": "보류", "expires_at": iso(1)})
        result = judge.judge_entry(entry, {"data_at": iso(1)}, NOW)
        self.assertTrue(result["known_issue"]["expired"])
        self.assertEqual(result["status"], "warn")
        self.assertIn("known_issue_expired", result["reasons"])

    def test_alert_transition_dry_run_and_enabled(self):
        dry = judge.alert_transition("ok", "warn", alerts_enabled=False)
        self.assertTrue(dry["would_notify"])
        self.assertFalse(dry["should_alert"])
        live = judge.alert_transition("ok", "warn", alerts_enabled=True)
        self.assertTrue(live["should_alert"])
        self.assertEqual(live["action"], "notify")

    def test_no_transition_no_alert_and_recovery(self):
        self.assertEqual(judge.alert_transition("warn", "warn", True)["action"], "none")
        recovery = judge.alert_transition("critical", "ok", alerts_enabled=False)
        self.assertTrue(recovery["recovered"])
        self.assertEqual(recovery["action"], "would_notify_recovery")

    def test_registry_has_21_entries_and_alerts_enabled(self):
        registry = json.loads((ROOT / "config" / "sla_registry.json").read_text(encoding="utf-8"))
        self.assertEqual(len(registry["entries"]), 21)
        self.assertEqual(len({e["id"] for e in registry["entries"]}), 21)
        self.assertIs(registry["alerts"]["enabled"], True)
        self.assertEqual(registry["alerts"]["mode"], "live")


class MonitoringTest(unittest.TestCase):
    def test_stale_source_escalates_fresh_aggregate(self):
        result = judge.judge_entry(ENTRY, {"data_at": iso(1), "sources": [{"id": "a", "data_at": iso(1)}, {"id": "b", "data_at": iso(50)}]}, NOW, "ok", True)
        self.assertEqual(result["status"], "warn")
        self.assertEqual(result["source_summary"]["total"], 2)
        self.assertIn("source_age_warn:b", result["reasons"])
        self.assertTrue(result["alert"]["should_alert"])

    def test_missing_source_timestamp_is_unknown(self):
        result = judge.judge_sources([{"id": "a"}], NOW, 36, 72)
        self.assertEqual(result["status"], "unknown")
        self.assertIn("source_timestamp_missing", result["sources"][0]["reasons"])

    def test_ledger_stagnation_unchanged_source_alerts(self):
        previous = {"generated_at": iso(30), "source_pulse_generated_at": iso(30)}
        watch = judge.ledger_stagnation(previous, NOW, source_generated_at=iso(30), previous_state="ok", alerts_enabled=True)
        self.assertEqual(watch["status"], "critical")
        self.assertTrue(watch["source_unchanged"])
        self.assertIn("ledger_source_unchanged", watch["reasons"])
        self.assertTrue(watch["alert"]["should_alert"])

    def test_ledger_stagnation_fresh_is_ok(self):
        previous = {"generated_at": iso(1), "source_pulse_generated_at": iso(2)}
        watch = judge.ledger_stagnation(previous, NOW, source_generated_at=iso(1))
        self.assertEqual(watch["status"], "ok")
        self.assertFalse(watch["source_unchanged"])


class ProbeTest(unittest.TestCase):
    def test_429_is_not_retried(self):
        calls = []

        def opener(request, timeout):
            calls.append(request.full_url)
            raise urllib.error.HTTPError(request.full_url, 429, "Too Many Requests", hdrs=None, fp=None)

        result = probes.probe_url("https://example.invalid/data.json", opener=opener)
        self.assertEqual(len(calls), 1)
        self.assertEqual(result["attempts"], 1)
        self.assertTrue(result["rate_limited"])
        self.assertEqual(result["status"], 429)

    def test_unconfigured_side_is_skipped(self):
        result = probes.probe_url(None)
        self.assertTrue(result["skipped"])
        self.assertEqual(result["attempts"], 0)


if __name__ == "__main__":
    unittest.main()
