#!/usr/bin/env python3
"""Unit tests for LetsHub monitoring, action planning, and bounded auto-remediation."""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from decide_ops_actions import build_action_plan
from remediate_ecosystem import select_candidates


class TestOpsMonitoring(unittest.TestCase):
    def test_action_plan_includes_broken_and_cancelled_workflows(self):
        live = {
            "services": [
                {
                    "id": "camp",
                    "status": "degraded",
                    "label": "워크플로우 실패",
                    "workflows_summary": {
                        "total": 18,
                        "broken_count": 2,
                        "broken": [
                            {"name": "Shorts sync", "workflow_id": 11, "run_id": 1001, "conclusion": "cancelled", "event": "schedule", "url": "https://x/1"},
                            {"name": "Content judge", "workflow_id": 12, "run_id": 1002, "conclusion": "failure", "event": "schedule", "url": "https://x/2"},
                        ],
                    },
                }
            ]
        }
        plan = build_action_plan({"issues": []}, live, now_iso="2026-12-02T00:00:00+00:00")
        self.assertEqual(plan["status"], "actions_required")
        self.assertEqual(len(plan["actions"]), 2)
        self.assertEqual(plan["actions"][0]["action"], "dispatch_workflow")
        self.assertEqual(plan["actions"][1]["action"], "rerun_or_dispatch_workflow")

    def test_remediator_respects_cooldown_and_active_runs(self):
        now = datetime(2026, 12, 2, 2, 0, tzinfo=timezone.utc)
        live = {
            "services": [
                {
                    "id": "camp",
                    "workflows_summary": {
                        "broken": [
                            {"name": "Shorts sync", "workflow_id": 11, "run_id": 1001, "conclusion": "cancelled", "event": "schedule", "created_at": "2026-12-02T00:00:00Z", "active_now": False},
                            {"name": "Drive times", "workflow_id": 12, "run_id": 1002, "conclusion": "cancelled", "event": "schedule", "created_at": "2026-12-02T00:00:00Z", "active_now": True},
                            {"name": "Content judge", "workflow_id": 13, "run_id": 1003, "conclusion": "failure", "event": "schedule", "created_at": "2026-12-02T00:00:00Z", "run_attempt": 1, "active_now": False},
                        ]
                    },
                }
            ]
        }
        history = {"last_attempts": {"camp:Shorts sync": {"at": "2026-12-02T01:00:00+00:00", "status": "triggered"}}}
        picked = select_candidates(live, history, now)
        self.assertEqual(len(picked), 1)
        self.assertEqual(picked[0]["workflow_name"], "Content judge")
        self.assertEqual(picked[0]["action"], "rerun_failed_jobs")


if __name__ == "__main__":
    unittest.main()
