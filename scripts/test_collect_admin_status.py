"""collect_admin_status 단위 테스트 — 네트워크 없이 fetch 를 바꿔 끼워 상태 전환 로그를 확인한다."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect_admin_status as c  # noqa: E402


def status(level, issues):
    return {"schema": "lets_service_admin_status_v1", "generated_at": "2026-12-04T00:00:00+00:00", "overall": {"level": level, "high": len(issues), "medium": 0, "low": 0},
            "kpis": [{"label": "건수", "value": 5, "unit": "건"}], "datasets": [{"records": 0, "files": 1}, {"records": 3, "files": 1, "stale": "medium"}],
            "issues": [{"severity": "high", "key": k, "title": k, "detail": ""} for k in issues], "storage": {"bytes": 10}}


class CollectTest(unittest.TestCase):
    def run_once(self, tmp, payloads):
        c.OUT, c.LOG = Path(tmp) / "a.json", Path(tmp) / "log.jsonl"
        c.SERVICES = [("law", "렛츠로", "https://x/law/"), ("hair", "렛츠헤어", "https://x/hair/")]
        c.fetch = lambda url: payloads[url.split("/")[3]]
        c.main()
        return json.loads(c.OUT.read_text(encoding="utf-8")), [json.loads(x) for x in c.LOG.read_text(encoding="utf-8").splitlines()]

    def test_transitions_and_missing(self):
        with tempfile.TemporaryDirectory() as tmp:
            snap, log = self.run_once(tmp, {"law": (200, status("ok", []), None), "hair": (404, None, "HTTP 404")})
            law = next(s for s in snap["services"] if s["id"] == "law")
            self.assertTrue(law["ok"]); self.assertEqual(law["datasets"], {"total": 2, "empty": 1, "stale": 1, "missing": 0})
            self.assertFalse(next(s for s in snap["services"] if s["id"] == "hair")["ok"])      # 없는 파일은 채우지 않고 ok=false
            self.assertEqual(len(log), 2)
            snap, log = self.run_once(tmp, {"law": (200, status("attn", ["empty-x"]), None), "hair": (404, None, "HTTP 404")})
            kinds = [e["kind"] for e in log[2:]]
            self.assertIn("level_changed", kinds); self.assertIn("issue_opened", kinds)
            snap, log = self.run_once(tmp, {"law": (None, None, "URLError"), "hair": (404, None, "HTTP 404")})
            self.assertTrue(next(s for s in snap["services"] if s["id"] == "law")["ok"])         # 일시 실패는 직전 값 유지
            self.assertEqual(log[-1]["kind"], "fetch_failed")


if __name__ == "__main__":
    unittest.main()
