#!/usr/bin/env python3
"""Create a concrete action plan from self_audit.json and live_operations.json."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def build_action_plan(audit: dict, live: dict, now_iso: str | None = None) -> dict:
    actions = []
    for issue in audit.get("issues", []):
        sid = issue.get("service_id") or "lets"
        kind = issue.get("kind")
        if kind == "not_configured":
            actions.append({"priority": "P1", "service_id": sid, "action": "add_observability_json", "reason": "원장 URL이 아직 비어 있습니다."})
        elif kind == "unreachable":
            actions.append({"priority": "P1", "service_id": sid, "action": "publish_latest_observability", "reason": issue.get("detail") or "원장에 접근할 수 없습니다."})
        elif kind == "collection_volume_not_observed":
            actions.append({"priority": "P1", "service_id": "all", "action": "emit_ingest_count_events", "reason": "오늘·전일 실제 적재량 이벤트가 부족합니다."})
        elif kind == "retired_service_active":
            actions.append({"priority": "P0", "service_id": sid, "action": "retire_references", "reason": f"폐기된 서비스({issue.get('successor')})가 활성 목록에 남아 있습니다."})
        else:
            actions.append({"priority": "P2", "service_id": sid, "action": "inspect_truth_gap", "reason": str(kind)})

    for svc in live.get("services", []):
        sid = svc.get("id") or "unknown"
        broken = (svc.get("workflows_summary") or {}).get("broken") or []
        for bw in broken:
            is_cancel = bw.get("conclusion") == "cancelled"
            actions.append({
                "priority": "P1" if not is_cancel else "P2",
                "service_id": sid,
                "workflow_id": bw.get("workflow_id"),
                "run_id": bw.get("run_id"),
                "action": "dispatch_workflow" if is_cancel else "rerun_or_dispatch_workflow",
                "workflow": bw.get("name"),
                "reason": f"{bw.get('name')} {'예약 취소(큐 밀림)' if is_cancel else bw.get('conclusion')}",
                "url": bw.get("url"),
            })
        if svc.get("status") == "degraded" and not broken and "신선도" in str(svc.get("label") or ""):
            actions.append({
                "priority": "P1",
                "service_id": sid,
                "action": "check_stale_collector",
                "reason": str(svc.get("detail") or "수집 원장 신선도 경과"),
                "url": svc.get("url"),
            })

    return {
        "schema": "lets_ops_action_plan_v2",
        "generated_at": now_iso or datetime.now(timezone.utc).isoformat(),
        "status": "actions_required" if actions else "clear",
        "actions": actions,
        "policy": "자동 복구는 쿨다운·상한 내에서 실패/예약취소 워크플로우 재시도까지만 수행하며, 원천 데이터를 임의로 변조하지 않습니다.",
    }


def main() -> int:
    audit = load_json(ROOT / "data/observability/self_audit.json", {"issues": []})
    live = load_json(ROOT / "data/live_operations.json", {"services": []})
    result = build_action_plan(audit, live)
    (ROOT / "data/observability/action_plan.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"status": result["status"], "actions": len(result["actions"])}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
