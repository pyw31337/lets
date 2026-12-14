#!/usr/bin/env python3
"""Collect a small, public-safe GitHub operations snapshot for LetsHub.

The Pages site never receives a token. This job is the server-side collector;
it writes only links, counts and run metadata to data/live_operations.json.
"""
from __future__ import annotations

import json
import os
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

OWNER = "pyw31337"
REPOS = [
    ("news", "뉴스보드"), ("culture", "컬처플로우"),
    ("pick", "렛츠픽"), ("hair", "렛츠헤어"), ("meat", "렛츠미트"),
    ("cart", "렛츠카트"), ("camp", "렛츠캠핑"), ("cctv", "렛츠CCTV"),
    ("metro", "렛츠메트로"), ("calendar", "렛츠캘린더"), ("law", "렛츠로"),
    ("insu", "렛츠인슈"), ("people", "렛츠피플"), ("asset", "렛츠에셋"),
    ("art", "렛츠아트"), ("music", "렛츠뮤직"), ("limery", "라임리"),
    # 2026-12-07: 커버리지 100% — 그동안 허브에 없던 저장소를 추가하고,
    # 쇼핑·가격 원장은 렛츠카트가 단일 담당하므로 중복 추적을 두지 않습니다.
    ("all", "올"), ("yasu", "야스"),
    ("cultureflow-ai-test", "컬처플로우 AI 테스트"),
]
# A recent deployment is not enough to call a collector healthy. These
# windows make stale schedules visible instead of silently reporting green.
MAX_AGE_HOURS = {
    "news": 2, "culture": 36, "cctv": 12, "calendar": 36,
    "camp": 36, "meat": 36, "metro": 36, "pick": 36, "cart": 36,
    "hair": 36, "law": 36, "insu": 36, "people": 36, "asset": 36, "art": 36, "music": 36, "limery": 36,
    "all": 8760, "yasu": 8760, "cultureflow-ai-test": 48,
}
# Some repositories have deployment/recovery workflows that can run after a
# collector. Prefer the primary data workflow so a recovery run cannot mask a
# stale or failed ingestion run.
PRIMARY_WORKFLOWS = {
    "news": {"collect-news", "collect.yml"},
    "music": {"Validate Music Catalog Package"},
    "cultureflow-ai-test": {"Daily Data Update", "daily-update.yml"},
}
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/live_operations.json"
RUN_EVENTS = ROOT / "data/automation_runs.json"
SNAPSHOT_HISTORY = ROOT / "data/observability/snapshot_history.json"
KST = timezone(timedelta(hours=9))
OBSERVABILITY_SOURCES = json.loads(
    (ROOT / "data/observability/source_registry.json").read_text(encoding="utf-8")
)["sources"]
NEWS_OBSERVABILITY_URL = OBSERVABILITY_SOURCES["news"]
SERVICE_LIFECYCLE = json.loads(
    (ROOT / "data/service_lifecycle.json").read_text(encoding="utf-8")
).get("services", {})
# 서버 수집을 하지 않는 것이 설계인 서비스(정적·보류·클라이언트 전용)는 원장 신선도로
# 장애를 판정하지 않습니다. 2026-12-15 렛츠헤어는 다른 미용실 검색 없이 제이헤어
# 단일 매장만 지원하는 정적 서비스로 확정되어, 카카오 로컬 다중 매장 주기 수집을
# 하지 않습니다. 그래도 원장이 묵었다는 이유로 계속 '원장 신선도 경과'가 뜨면
# 실제 수집 장애와 구분되지 않습니다.
NO_COLLECTION_MODES = {"static", "paused", "client_local"}


def no_collection_by_design(service_id: str) -> bool:
    """서버 수집이 없는 설계(정적·보류·클라이언트 전용)인지 판정합니다."""
    return SERVICE_LIFECYCLE.get(service_id, {}).get("monitoring_mode") in NO_COLLECTION_MODES


def no_collection_state(service_id: str) -> tuple[str, str, str]:
    """수집 없는 설계의 서비스에 보여 줄 (상태, 라벨, 사유)를 원장(lifecycle)에서 만듭니다."""
    lifecycle = SERVICE_LIFECYCLE.get(service_id, {})
    mode = lifecycle.get("monitoring_mode")
    if mode not in NO_COLLECTION_MODES:
        return "", "", ""
    paused = mode == "paused"
    label = lifecycle.get("state_label") or ("잠정 보류" if paused else "정적 서비스(수집 없음)")
    detail = lifecycle.get("reason") or "서버 수집이 없는 서비스입니다."
    return ("paused" if paused else "static"), label, detail


def get_json(path: str, token: str | None):
    url = "https://api.github.com" + path
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "letshub-live-ops"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    for attempt in range(3):
        try:
            with urlopen(Request(url, headers=headers), timeout=15) as response:
                return json.loads(response.read().decode("utf-8")), None
        except HTTPError as exc:
            # Cross-repository GITHUB_TOKEN access is commonly rejected. Public
            # repositories can still be observed without a token.
            if exc.code in (401, 403) and token:
                try:
                    with urlopen(Request(url, headers={"Accept": "application/vnd.github+json", "User-Agent": "letshub-live-ops"}), timeout=15) as response:
                        return json.loads(response.read().decode("utf-8")), None
                except Exception:
                    pass
            if exc.code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(1 + attempt)
                continue
            return None, f"HTTP {exc.code}"
        except (URLError, TimeoutError, json.JSONDecodeError) as exc:
            if attempt < 2:
                time.sleep(1 + attempt)
                continue
            return None, str(exc)
    return None, "request failed"


def iso(value: str | None) -> str | None:
    return value


def get_public_json(url: str):
    try:
        stamp = int(time.time() // 60)
        with urlopen(Request(f"{url}?t={stamp}", headers={"Accept": "application/json", "User-Agent": "letshub-live-ops"}), timeout=15) as response:
            return json.loads(response.read().decode("utf-8")), None
    except Exception as exc:
        return None, str(exc)


def record_workflow_events(services: list[dict]) -> None:
    """Keep a deduplicated execution ledger without inventing record volume.

    GitHub Actions tells us that a workflow ran, not how many business records
    it collected.  This ledger is intentionally limited to execution evidence;
    individual collectors may append ``observed.count`` when they know it.
    """
    try:
        ledger = json.loads(RUN_EVENTS.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        ledger = {"schema_version": "1.1.0", "runs": []}
    runs = ledger.setdefault("runs", [])
    seen = {str(run.get("source_run_id")) for run in runs if run.get("source_run_id")}
    for service in services:
        latest = service.get("latest_run") or {}
        url = latest.get("url")
        # The URL is stable per Actions run and works as an opaque run key.
        if not url or url in seen:
            continue
        conclusion, status = latest.get("conclusion"), latest.get("status")
        event_status = "SUCCESS" if conclusion == "success" else "FAILED" if conclusion in {"failure", "timed_out"} else "PENDING"
        runs.append({
            "source_run_id": url,
            "service_id": service.get("id"),
            "source": "github_actions",
            "workflow": latest.get("name"),
            "stage": "UNCLASSIFIED",
            "status": event_status,
            "completed_at": service.get("updated_at"),
            "observed": {"count": None, "unit": None},
            "note": "Workflow execution evidence only; collection volume was not reported by the workflow.",
        })
    # Prevent an indefinitely growing public asset.  90 days of 5-minute scans
    # is excessive because only new workflow runs are recorded; 5,000 is ample.
    ledger["schema_version"] = "1.1.0"
    ledger["generated_at"] = datetime.now(timezone.utc).isoformat()
    ledger["runs"] = runs[-5000:]
    ledger["note"] = "Workflow execution evidence. observed.count is populated only by collectors that report a real persisted-record count."
    RUN_EVENTS.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _update_snapshot_history(service_id: str, observed_at: str, run_id: str, snapshot_count: int) -> tuple[int | None, str | None, int | None]:
    """Record daily cumulative snapshot and return (delta, prev_date, prev_count) if computable."""
    try:
        day_kst = datetime.fromisoformat(observed_at.replace("Z", "+00:00")).astimezone(KST).date().isoformat()
    except ValueError:
        return None, None, None
    try:
        history = json.loads(SNAPSHOT_HISTORY.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        history = {"schema": "lets_snapshot_history_v1", "services": {}}
    svc_hist = history.setdefault("services", {}).setdefault(service_id, {})
    prev_dates = sorted(d for d in svc_hist.keys() if d < day_kst)
    delta = None
    prev_date = None
    prev_count = None
    if prev_dates:
        prev_date = prev_dates[-1]
        prev_val = svc_hist[prev_date].get("count")
        yesterday = (datetime.fromisoformat(day_kst).date() - timedelta(days=1)).isoformat()
        if prev_date == yesterday and isinstance(prev_val, (int, float)) and snapshot_count >= prev_val:
            prev_count = int(prev_val)
            delta = int(snapshot_count - prev_count)
    svc_hist[day_kst] = {
        "count": int(snapshot_count),
        "observed_at": observed_at,
        "run_id": run_id,
    }
    for old_day in sorted(svc_hist.keys())[:-30]:
        svc_hist.pop(old_day, None)
    SNAPSHOT_HISTORY.parent.mkdir(parents=True, exist_ok=True)
    SNAPSHOT_HISTORY.write_text(json.dumps(history, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return delta, prev_date, prev_count


def record_observed_ingest(service_id: str, observability: dict | None) -> None:
    """Append a run only when a public observability ledger proves a count.

    Prefers explicit ``counts.increment`` (or ``counts.vote_rows`` for news).
    For cumulative record counts, use only consecutive days. Bundle counts
    describe published packaging and carry no evidence of a new source record.
    """
    if not isinstance(observability, dict):
        return
    run_id = observability.get("run_id")
    observed_at = observability.get("observed_at") or observability.get("observed_at_kst")
    counts = observability.get("counts") or {}
    collect = (observability.get("stages") or {}).get("collect") or {}
    if not run_id or not observed_at or collect.get("status") not in {"success", "observed"}:
        return

    explicit_count = counts.get("vote_rows") if service_id == "news" else counts.get("increment")
    unit = "vote_rows" if service_id == "news" else ("bundles" if isinstance(counts.get("bundles"), (int, float)) and not isinstance(counts.get("records"), (int, float)) else "records")
    basis = "explicit_increment"
    extra_observed = {}

    if isinstance(explicit_count, (int, float)):
        count = int(explicit_count)
    else:
        snapshot_val = counts.get("records")
        if not isinstance(snapshot_val, (int, float)):
            return
        delta, prev_date, prev_count = _update_snapshot_history(service_id, observed_at, str(run_id), int(snapshot_val))
        if delta is None:
            return
        count = delta
        basis = "snapshot_delta"
        extra_observed = {"prev_date": prev_date, "prev_count": prev_count, "current_count": int(snapshot_val)}

    try:
        ledger = json.loads(RUN_EVENTS.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        ledger = {"schema_version": "1.1.0", "runs": []}
    runs = ledger.setdefault("runs", [])
    source_run_id = f"{service_id}-observability:{run_id}"
    if any(run.get("source_run_id") == source_run_id for run in runs):
        return
    runs.append({
        "source_run_id": source_run_id,
        "service_id": service_id,
        "source": observability.get("source") or "service_observability",
        "workflow": observability.get("workflow"),
        "stage": "INGEST",
        "status": "SUCCESS",
        "completed_at": observed_at,
        "observed": {"count": count, "unit": unit, "kind": "increment", "basis": basis, **extra_observed},
        "note": "Source-backed public observability ledger.",
    })
    ledger["schema_version"] = "1.1.0"
    ledger["generated_at"] = datetime.now(timezone.utc).isoformat()
    ledger["runs"] = runs[-5000:]
    ledger["note"] = "Workflow execution evidence. observed.count is populated only by collectors that report a real persisted-record count."
    RUN_EVENTS.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def record_observed_news_ingest(observability: dict | None) -> None:
    """Backward-compatible NewsBoard wrapper."""
    record_observed_ingest("news", observability)


ART_RAW = "https://raw.githubusercontent.com/pyw31337/art/main"
NODE_STALE_HOURS = 5  # 노드는 2시간마다 돈다 → 5시간 넘게 소식이 없으면 멈춘 것으로 본다


def collect_local_nodes(now: datetime, incidents: list[dict], warnings: list[str]) -> list[dict]:
    """집 아이맥·회사 맥미니처럼 GitHub Actions 밖에서 도는 기기의 실측 상태(하트비트)를 읽는다.
    비밀값은 읽지도 싣지도 않는다. 하트비트가 없으면 정상으로 가정하지 않고 '확인 불가'로 둔다."""
    cfg, err = get_public_json(f"{ART_RAW}/config/nodes.json")
    if err or not isinstance(cfg, dict):
        warnings.append(f"art nodes: {err}")
        return []
    out = []
    for node, info in (cfg.get("nodes") or {}).items():
        if not info.get("active", True) or info.get("shard") is None:
            continue
        hb, herr = get_public_json(f"{ART_RAW}/data/state/{node}/heartbeat.json")
        entry = {"id": node, "label": info.get("label") or node, "service": "art", "status": "unknown", "label_ko": "확인 불가",
                 "detail": "하트비트를 읽지 못했습니다", "finished": None, "age_hours": None}
        if herr or not isinstance(hb, dict):
            warnings.append(f"node {node}: heartbeat {herr}")
            out.append(entry)
            continue
        finished = hb.get("finished")
        age = None
        try:
            age = round((now - datetime.fromisoformat(str(finished).replace("Z", "+00:00"))).total_seconds() / 3600, 2)
        except (ValueError, TypeError):
            pass
        ops = hb.get("ops") or {}
        room, ahead = ops.get("r2_room_bytes"), ops.get("git_ahead")
        problems = []
        if age is None or age > NODE_STALE_HOURS:
            problems.append(f"{'기록 없음' if age is None else f'{age:.1f}시간째 소식 없음'}")
        if isinstance(ahead, int) and ahead >= 3:
            problems.append(f"푸시 안 된 커밋 {ahead}개")
        if "ops" in hb and room is None and not ops.get("error"):
            problems.append("R2 업로드 중단 상태")
        limit, measured = ops.get("r2_limit_bytes"), ops.get("r2_measured_bytes")
        entry.update({
            "finished": finished, "age_hours": age, "host": hb.get("host"), "code": hb.get("code"),
            "roles": hb.get("roles"), "vault_disk": hb.get("vault_disk"), "local_free_gb": hb.get("local_free_gb"),
            "voice_engine": hb.get("voice_engine"), "local_ai": hb.get("local_ai"),
            "r2": {"limit_bytes": limit, "measured_bytes": measured, "room_bytes": room, "note": ops.get("r2_note")},
            "git_ahead": ahead, "ledger": ops.get("ledger"),
        })
        if problems:
            entry.update(status="degraded", label_ko="주의", detail=" · ".join(problems))
            incidents.append({"severity": "high" if (age is None or age > NODE_STALE_HOURS * 2) else "medium",
                              "title": f"{node} 기기 {entry['detail']}", "service": "렛츠아트", "why": "로컬 노드 하트비트",
                              "action": "해당 기기의 예약 작업·네트워크·git 상태 확인", "href": f"https://github.com/pyw31337/art/blob/main/data/state/{node}/heartbeat.json",
                              "updated_at": finished})
        else:
            entry.update(status="healthy", label_ko="정상", detail="최근 실행 정상 · 푸시 지연 없음")
        out.append(entry)
    return out


def private_run_snapshot(run: dict) -> dict:
    """Accept only the fields that are safe to show for a private repository."""
    status = run.get("status")
    if status not in {"queued", "in_progress", "waiting", "pending", "requested", "completed"}:
        return {}
    conclusion = run.get("conclusion")
    if conclusion not in {"success", "failure", "cancelled", "timed_out", "skipped", "neutral",
                          "startup_failure", "action_required", "stale"}:
        conclusion = None
    try:
        updated_at = datetime.fromisoformat(str(run.get("updated_at")).replace("Z", "+00:00"))
    except ValueError:
        return {}
    if updated_at.tzinfo is None:
        return {}
    return {"status": status, "conclusion": conclusion, "updated_at": updated_at.astimezone(timezone.utc).isoformat()}


def redact_private(services: list[dict], incidents: list[dict], private_repos: set[str]) -> None:
    """비공개 저장소의 이슈 제목·워크플로 이름·실패 단계명은 공개 허브(data/*.json)에 싣지 않는다.
    '무엇이 몇 건 어떤 상태인지'만 남기고 내용은 가린다 (RULE #73: 가족 정보 외부 노출 금지)."""
    for service in services:
        if service.get("id") not in private_repos:
            continue
        latest = service.get("latest_run") or {}
        latest["name"] = "(비공개 워크플로)" if latest.get("name") else None
        latest["failed_steps"] = [f"단계 {i + 1}" for i, _ in enumerate(latest.get("failed_steps") or [])]
        latest["url"] = None
        summary = service.get("workflows_summary") or {}
        for i, broken in enumerate(summary.get("broken") or []):
            broken["name"], broken["url"] = f"(비공개 워크플로 {i + 1})", None
        service["detail"] = {"degraded": "비공개 저장소 — 상세 내용은 공개 화면에 표시하지 않습니다"}.get(service.get("status"), service.get("detail"))
    names = {s.get("name") for s in services if s.get("id") in private_repos}
    for inc in incidents:
        if inc.get("service") in names:
            kind = "이슈" if "이슈 #" in inc.get("title", "") else "실행 이상"
            inc["title"] = f"{inc.get('service')} 비공개 저장소 {kind} (내용 생략)"
            inc["why"], inc["href"] = "비공개 저장소", f"https://github.com/{OWNER}/{[s['id'] for s in services if s.get('name') == inc.get('service')][0]}"


def main() -> int:
    status_token = os.getenv("LETS_STATUS_TOKEN")
    token = status_token or os.getenv("GITHUB_TOKEN")
    now = datetime.now(timezone.utc)
    services, incidents, checks, warnings = [], [], [], []
    private_repos: set[str] = set()  # 토큰이 비공개 저장소까지 읽으므로, 공개 화면에 내용이 새지 않게 아래에서 가린다
    for repo, name in REPOS:
        base = f"/repos/{OWNER}/{repo}"
        lifecycle = SERVICE_LIFECYCLE.get(repo, {})
        known_private = repo == "limery"
        meta, error = get_json(base, token) if status_token or not known_private else (None, None)
        private = known_private or (meta or {}).get("private") is True
        if private:
            latest = {}
            actions_source = "unavailable"
            if status_token and (meta or {}).get("default_branch"):
                branch = urlencode({"branch": meta["default_branch"], "per_page": 30})
                runs, runs_error = get_json(f"{base}/actions/runs?{branch}", status_token)
                if not runs_error:
                    actions_source = "github_api"
                    for run in (runs or {}).get("workflow_runs", []):
                        if run.get("event") not in {"schedule", "workflow_dispatch"}:
                            continue
                        if repo == "limery" and run.get("path") == ".github/workflows/observability.yml":
                            continue
                        latest = private_run_snapshot(run)
                        if latest:
                            break
            services.append({
                "id": repo, "name": name, "status": "degraded", "label": "실행 확인",
                "detail": "비공개 저장소의 집계 상태를 확인합니다.",
                "updated_at": None, "age_hours": None, "open_issues": None,
                "url": f"https://github.com/{OWNER}/{repo}/actions",
                "repo": f"https://github.com/{OWNER}/{repo}", "next": "실행 또는 집계 확인",
                "latest_run": latest, "actions_source": actions_source,
                "workflows_summary": {"total": None, "broken_count": None, "broken": []},
            })
            continue
        runs, runs_error = get_json(base + "/actions/runs?per_page=100", token)
        recent_workflows, _ = get_json(base + "/actions/workflows?per_page=50", token)
        active_wf_names = {w.get("name") for w in ((recent_workflows or {}).get("workflows") or []) if w.get("state") == "active" and w.get("name")}
        issues, _ = get_json(base + "/issues?state=open&per_page=10&sort=updated", token) if (meta or {}).get("private") is False else (None, None)
        if error and not meta:
            warnings.append(f"{repo}: {error}")
        if runs_error:
            warnings.append(f"{repo} runs: {runs_error}")
        run_items = (runs or {}).get("workflow_runs", []) if isinstance(runs, dict) else []
        primary = PRIMARY_WORKFLOWS.get(repo)
        relevant_runs = [
            r for r in run_items
            if not primary or r.get("name") in primary or str(r.get("path", "")).endswith("/collect.yml")
        ]
        latest = (relevant_runs or run_items)[0] if run_items else {}
        latest_by_wf = {}
        active_now_wfs = set()
        for r in run_items:
            wname = r.get("name")
            if not wname or (active_wf_names and wname not in active_wf_names):
                continue
            if r.get("status") in {"in_progress", "queued", "waiting"}:
                active_now_wfs.add(wname)
            elif r.get("status") == "completed" and wname not in latest_by_wf:
                latest_by_wf[wname] = r
        broken_workflows = []
        for wname, wf_run in latest_by_wf.items():
            concl = wf_run.get("conclusion")
            ev = wf_run.get("event")
            if concl in {"failure", "timed_out", "startup_failure"} or (concl == "cancelled" and ev == "schedule"):
                broken_workflows.append({
                    "name": wname,
                    "workflow_id": wf_run.get("workflow_id"),
                    "run_id": wf_run.get("id"),
                    "run_attempt": wf_run.get("run_attempt") or 1,
                    "conclusion": concl,
                    "event": ev,
                    "created_at": wf_run.get("created_at"),
                    "updated_at": wf_run.get("updated_at"),
                    "url": wf_run.get("html_url"),
                    "active_now": wname in active_now_wfs,
                })
        failed_steps = []
        jobs_error = None
        if latest.get("id"):
            jobs, jobs_error = get_json(f"{base}/actions/runs/{latest['id']}/jobs?per_page=100", token)
            if isinstance(jobs, dict):
                for job in jobs.get("jobs", []):
                    for step in job.get("steps", []) or []:
                        if step.get("conclusion") == "failure":
                            failed_steps.append(f"{job.get('name', 'job')}: {step.get('name', 'step')}")
            if jobs_error:
                warnings.append(f"{repo} jobs: {jobs_error}")
        latest_time = latest.get("updated_at") or latest.get("created_at")
        conclusion = latest.get("conclusion")
        age_hours = None
        if latest_time:
            try:
                age_hours = round((now - datetime.fromisoformat(latest_time.replace("Z", "+00:00"))).total_seconds() / 3600, 2)
            except ValueError:
                age_hours = None
        recent_failures = [r for r in (relevant_runs or run_items) if r.get("conclusion") in ("failure", "cancelled", "timed_out") and r.get("updated_at") and (now - datetime.fromisoformat(r["updated_at"].replace("Z", "+00:00"))).total_seconds() < 86400]
        open_items = [i for i in (issues or []) if "pull_request" not in i]
        status = "healthy"
        label, detail, next_action = "정상", "최근 GitHub Actions 실행 정상", "예약 실행 유지"
        if not latest:
            status, label, detail, next_action = "degraded", "확인 필요", "최근 실행 없음", "workflow 실행 또는 권한 확인"
            if error or runs_error:
                label, detail = "접근 확인", "GitHub Actions API 접근 권한 또는 저장소 공개 범위를 확인해야 합니다"
        elif conclusion in ("failure", "cancelled", "timed_out"):
            status, label = "degraded", "실패 감지"
            detail = f"최근 workflow {conclusion} · {latest.get('name', 'workflow')}"
            next_action = "실패 로그 확인 후 재실행"
        elif latest.get("status") in ("queued", "in_progress"):
            status, label = "degraded", "진행 중"
            detail = f"{latest.get('name', 'workflow')} 실행 중"
            next_action = "완료 결과 확인"
        elif conclusion != "success":
            status, label = "degraded", "결과 미확인"
            detail = f"최근 workflow 결과가 {conclusion or 'unknown'}입니다"
            next_action = "실행 결과와 로그 확인"
        elif failed_steps:
            status, label = "degraded", "단계 실패"
            detail = f"workflow는 완료됐지만 실패 단계 {len(failed_steps)}개 감지"
            next_action = "실패 단계 로그 확인"
        elif (not no_collection_by_design(repo) and age_hours is not None
              and age_hours > MAX_AGE_HOURS.get(repo, 36)):
            status, label = "degraded", "신선도 경과"
            detail = f"최근 성공 실행이 {age_hours:.1f}시간 전입니다"
            next_action = "예약 실행과 수집 신선도 확인"
        # 단순 공지나 핀 고정 정보성 이슈는 실제 긴급 처리 장애(incident)가 아니므로 제외
        actual_issues = [
            i for i in open_items
            if not any(k in i.get("title", "") for k in ["공지", "📌", "📢", "에이전트 공유", "용량 알림", "표준 프로세스"])
        ]
        if actual_issues:
            for issue in actual_issues[:2]:
                incidents.append({
                    "severity": "medium",
                    "title": f"{repo} 이슈 #{issue['number']}: {issue['title']}",
                    "service": name,
                    "why": "GitHub 운영 조치 필요",
                    "action": "이슈 확인 및 대응",
                    "href": issue["html_url"],
                    "updated_at": issue.get("updated_at")
                })
        for run in recent_failures[:6]:
            latest_same = latest_by_wf.get(run.get("name"))
            if latest_same and latest_same.get("conclusion") == "success":
                continue  # 같은 워크플로의 최신 완료 실행이 성공 → 이미 복구된 일시 실패
            if run.get("conclusion") == "cancelled" and run.get("event") != "schedule":
                continue # 수동 취소만 제외하고, 예약 실행 중 취소(concurrency 등)는 장애 인시던트로 기록
            if any(i.get("service") == name and f": {run.get('name', 'workflow')}" in i.get("title", "") for i in incidents):
                continue  # 같은 서비스·워크플로 사건은 한 번만
            is_cancel = run.get("conclusion") == "cancelled"
            incidents.append({
                "severity": "medium" if is_cancel else "high",
                "title": f"{repo} {'예약 취소' if is_cancel else '실행 실패'}: {run.get('name', 'workflow')}",
                "service": name,
                "why": f"{'schedule_cancelled' if is_cancel else run.get('conclusion')} · {run.get('head_branch', 'main')}",
                "action": "자동 재실행 또는 실패 로그 확인",
                "href": run.get("html_url", f"https://github.com/{OWNER}/{repo}/actions"),
                "updated_at": run.get("updated_at")
            })
        seen_inc_urls = {inc.get("href") for inc in incidents if inc.get("href")}
        for bw in broken_workflows:
            dup = any(i.get("service") == name and f": {bw['name']}" in i.get("title", "") for i in incidents)
            if bw.get("url") and bw["url"] not in seen_inc_urls and not dup:
                seen_inc_urls.add(bw["url"])
                is_cancel = bw.get("conclusion") == "cancelled"
                incidents.append({
                    "severity": "medium" if is_cancel else "high",
                    "title": f"{repo} {'예약 취소' if is_cancel else '실행 실패'}: {bw['name']}",
                    "service": name,
                    "why": f"{'schedule_cancelled' if is_cancel else bw['conclusion']} · main",
                    "action": "자동 재실행 또는 실패 로그 확인",
                    "href": bw["url"],
                    "updated_at": bw.get("updated_at") or bw.get("created_at") or "",
                })
        if broken_workflows and status == "healthy":
            has_fail = any(b.get("conclusion") != "cancelled" for b in broken_workflows)
            status = "degraded"
            label = "워크플로우 실패" if has_fail else "예약 취소"
            detail = f"{len(broken_workflows)}개 워크플로우 이상: " + ", ".join(b["name"] for b in broken_workflows[:4])
            next_action = "이상 워크플로우 자동 재실행 및 로그 확인"
        service_entry = {
            "id": repo, "name": name, "status": status, "label": label,
            "detail": detail, "updated_at": iso(latest_time), "age_hours": age_hours,
            "url": f"https://github.com/{OWNER}/{repo}/actions",
            "repo": f"https://github.com/{OWNER}/{repo}", "next": next_action,
            "latest_run": {"name": latest.get("name"), "conclusion": conclusion, "status": latest.get("status"), "url": latest.get("html_url"), "failed_steps": failed_steps[:10]},
            "workflows_summary": {"total": len(latest_by_wf), "broken_count": len(broken_workflows), "broken": broken_workflows},
            "open_issues": len(open_items),
        }
        if lifecycle.get("monitoring_mode") == "client_local":
            service_entry["actions_source"] = "github_api"
            service_entry["upstream"] = lifecycle.get("upstream", [])
            service_entry["data_boundary"] = lifecycle.get("data_boundary")
        services.append(service_entry)
    # NewsBoard의 실제 산출물 원장을 workflow 실행 상태와 별도로 확인한다.
    # GitHub Actions 성공만으로 분석·품질·게시가 끝났다고 판단하지 않는다.
    news_obs, news_obs_error = get_public_json(NEWS_OBSERVABILITY_URL)
    news_service = next((s for s in services if s.get("id") == "news"), None)
    if news_service is not None:
        if news_obs_error:
            warnings.append(f"news observability: {news_obs_error}")
            news_service["observability"] = {"status": "access_unknown", "url": NEWS_OBSERVABILITY_URL}
        else:
            observed_at = news_obs.get("observed_at") if isinstance(news_obs, dict) else None
            obs_age = None
            if observed_at:
                try:
                    obs_age = round((now - datetime.fromisoformat(observed_at.replace("Z", "+00:00"))).total_seconds() / 3600, 2)
                except ValueError:
                    pass
            stages = (news_obs or {}).get("stages", {}) if isinstance(news_obs, dict) else {}
            news_service["observability"] = {
                "status": "observed",
                "observed_at": observed_at,
                "age_hours": obs_age,
                "run_id": (news_obs or {}).get("run_id"),
                "stages": stages,
                "counts": (news_obs or {}).get("counts", {}),
                "artifacts": (news_obs or {}).get("artifacts", {}),
                "url": NEWS_OBSERVABILITY_URL,
            }
            record_observed_news_ingest(news_obs)
            if obs_age is None or obs_age > MAX_AGE_HOURS["news"]:
                news_service["status"] = "degraded"
                news_service["label"] = "원장 신선도 경과"
                news_service["detail"] = "NewsBoard 실행 원장이 최신 수집 회차와 연결되지 않았습니다"
            elif any((stages.get(k) or {}).get("status") in {"failed", "degraded", "unknown"} for k in ("collect", "analyze", "quality")):
                news_service["status"] = "degraded"
                news_service["label"] = "데이터 단계 주의"
                news_service["detail"] = "실행 원장에 수집·분석·품질 단계 주의가 기록되어 있습니다"
            elif (stages.get("publish") or {}).get("status") != "success":
                news_service["status"] = "degraded"
                news_service["label"] = "게시 확인 대기"
                news_service["detail"] = "수집 원장은 있으나 data 게시 확인이 완료되지 않았습니다"

    # Other services can expose the same public contract. A workflow result is
    # never promoted to a healthy collector without a successful collect stage,
    # nor while secondary workflows are failing or the ledger itself is stale.
    for service in services:
        service_id = service.get("id")
        if service_id == "news" or service_id not in OBSERVABILITY_SOURCES:
            continue
        source_url = OBSERVABILITY_SOURCES[service_id]
        lifecycle = SERVICE_LIFECYCLE.get(service_id, {})
        if lifecycle.get("monitoring_mode") == "client_local":
            continue
        local_bridge = ROOT / "data/observability/limery_latest.json"
        if service_id == "limery" and local_bridge.is_file():
            try:
                observability = json.loads(local_bridge.read_text(encoding="utf-8"))
                source_error = None
            except (OSError, json.JSONDecodeError):
                observability, source_error = get_public_json(source_url)
        else:
            observability, source_error = get_public_json(source_url)
        if source_error or not isinstance(observability, dict):
            continue
        stages = observability.get("stages") or {}
        collect_stage = stages.get("collect") or {}
        collect_status = str(collect_stage.get("status") or "unknown")
        obs_at = observability.get("observed_at")
        obs_age = None
        if obs_at:
            try:
                obs_age = round((now - datetime.fromisoformat(str(obs_at).replace("Z", "+00:00"))).total_seconds() / 3600, 2)
            except ValueError:
                pass
        service["observability"] = {
            "status": "observed",
            "observed_at": obs_at,
            "age_hours": obs_age,
            "run_id": observability.get("run_id"),
            "stages": stages,
            "counts": observability.get("counts") or {},
            "url": source_url,
        }
        record_observed_ingest(service_id, observability)
        if service_id == "limery":
            service["updated_at"], service["age_hours"] = obs_at, obs_age
            if not service["latest_run"]:
                bridge_run = observability.get("latest_action_run")
                if isinstance(bridge_run, dict):
                    service["latest_run"] = private_run_snapshot(bridge_run)
                service["actions_source"] = "aggregate_bridge" if service["latest_run"] else "ledger_only"
        quality_status = str((stages.get("quality") or {}).get("status") or "unknown")
        wf_broken = (service.get("workflows_summary") or {}).get("broken") or []
        latest_run = service.get("latest_run") or {}
        failed_steps = latest_run.get("failed_steps") or []
        max_obs_age = MAX_AGE_HOURS.get(service_id, 48)
        if wf_broken or latest_run.get("conclusion") in {"failure", "timed_out", "startup_failure"}:
            has_fail = any(b.get("conclusion") != "cancelled" for b in wf_broken) or latest_run.get("conclusion") in {"failure", "timed_out", "startup_failure"}
            service["status"] = "degraded"
            service["label"] = "워크플로우 실패" if has_fail else "예약 취소"
            names = [b["name"] for b in wf_broken[:4]] or [latest_run.get("name") or "workflow"]
            service["detail"] = f"{len(wf_broken) or 1}개 워크플로우 이상: {', '.join(names)}"
            service["next"] = "이상 워크플로우 자동 재실행 및 로그 확인"
        elif failed_steps:
            service["status"] = "degraded"
            service["label"] = "단계 실패"
            service["detail"] = f"continue-on-error 단계 실패: {', '.join(str(x) for x in failed_steps[:3])}"
            service["next"] = "실패 단계 로그 확인"
        elif no_collection_by_design(service_id):
            # 정적·보류 서비스는 원장이 오래돼도 장애가 아닙니다. 마지막 관측값은 그대로
            # 남겨 두어 화면이 '마지막 수집 시각'을 근거로 보여 줄 수 있게 합니다.
            service["status"], service["label"], service["detail"] = no_collection_state(service_id)
            service["next"] = "추가 수집 없음"
        elif obs_age is not None and obs_age > max_obs_age:
            service["status"] = "degraded"
            service["label"] = "원장 신선도 경과"
            service["detail"] = f"관측 원장이 {round(obs_age, 1)}시간 경과했습니다 (기준 {max_obs_age}시간)"
            service["next"] = "수집기 실행 상태 확인"
        elif collect_status in {"success", "observed"} and quality_status == "success":
            service["status"] = "healthy"
            service["label"] = "실측 수집"
            service["detail"] = str(observability.get("note") or "원천 수집과 품질 검증 원장이 확인되었습니다")
            service["next"] = "예약 실행 유지"
        else:
            service["status"] = "degraded"
            if collect_status == "not_implemented":
                service["label"] = "수집 미구현"
            elif collect_status in {"success", "observed"} and quality_status not in {"success", "unknown"}:
                service["label"] = "품질 단계 주의"
            else:
                service["label"] = "수집 미관측"
            service["detail"] = str(observability.get("note") or "수집 원장에 성공 근거가 없습니다")
            service["next"] = "원천 수집기와 검증 원장 연결"

    # A green workflow is operational evidence only.  It cannot establish that
    # a source was fetched, data was persisted, or quality passed.
    for service in services:
        if SERVICE_LIFECYCLE.get(service.get("id"), {}).get("monitoring_mode") == "client_local":
            continue
        if "actions_source" in service:
            run_time = service["latest_run"].get("updated_at")
            service["actions_age_hours"] = round((now - datetime.fromisoformat(run_time)).total_seconds() / 3600, 2) if run_time else None
        if service.get("observability"):
            continue
        if no_collection_by_design(service.get("id") or ""):
            service["status"], service["label"], service["detail"] = no_collection_state(service.get("id") or "")
            service["next"] = "추가 수집 없음"
            continue
        if service.get("id") == "limery":
            service["status"] = "degraded"
            service["label"] = "비공개 원장"
            service["detail"] = "집계 원장은 비공개 저장소에 있어 LetsHub 공개 수집기가 읽을 수 없습니다"
            service["next"] = "공개 집계 브리지 또는 승인된 읽기 토큰 연결"
            continue
        service["status"] = "degraded"
        service["label"] = "수집 미관측"
        service["detail"] = "GitHub Actions 실행 기록만 있고 실제 수집·저장 원장이 없습니다"
        service["next"] = "수집기에서 observability/latest.json 발행"
    redact_private(services, incidents, private_repos)
    local_nodes = collect_local_nodes(now, incidents, warnings)
    incidents.sort(key=lambda x: (0 if x["severity"] == "high" else 1, x.get("updated_at") or ""), reverse=False)
    healthy = sum(s["status"] == "healthy" for s in services)
    degraded = sum(s["status"] == "degraded" for s in services)
    snapshot = {
        "schema_version": "2.0.0", "generated_at": now.isoformat(), "source": "github-actions-live",
        "overall": {"status": "attention" if degraded else "healthy", "label": f"운영 주의 {degraded}건" if degraded else "전체 정상", "healthy": healthy, "degraded": degraded, "blocked": 0, "note": "GitHub Actions·열린 이슈를 30분 간격으로 집계합니다."},
        "services": services, "local_nodes": local_nodes, "incidents": incidents[:30],
        "checks": [{"name": "GitHub API", "state": "pass" if not warnings else "warn", "value": f"{len(services)}개 저장소 · {len(warnings)}개 경고"}, {"name": "실시간 집계", "state": "pass", "value": "30분 간격 Actions"}],
        "warnings": warnings,
    }
    # Fail closed on authentication/rate-limit outages. Do not overwrite a
    # previously valid snapshot with an all-unknown red screen.
    if services and warnings and all(s["label"] == "접근 확인" for s in services):
        print("GitHub API 접근 실패: 기존 live_operations.json을 보존합니다.")
        return 2
    old = json.loads(OUT.read_text()) if OUT.exists() else None
    comparable = lambda x: {k: v for k, v in x.items() if k != "generated_at"}
    fresh_enough = False
    if old and old.get("generated_at"):
        try:
            fresh_enough = (now - datetime.fromisoformat(old["generated_at"])).total_seconds() < 1800
        except ValueError:
            pass
    if old and comparable(old) == comparable(snapshot) and fresh_enough:
        record_workflow_events(services)
        return 0
    OUT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n")
    record_workflow_events(services)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
