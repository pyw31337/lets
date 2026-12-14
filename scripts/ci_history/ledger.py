#!/usr/bin/env python3
"""전 서비스 GitHub Actions 실행 이력 원장 + 치명 판정 + 치명 알림 (렛츠허브).

- GitHub 가 보내는 'Run failed' 메일은 계정 설정이라 코드로 끌 수 없습니다.
  대신 모든 실행 결과를 여기 한곳에 쌓고(추적), 정말 당장 고쳐야 하는 건만 알립니다.
- 원장: data/ci_history/runs.jsonl (실행 1건 = 1줄, 실행 ID·시도 회차로 중복 제거)
- 요약: data/ci_history/summary.json (서비스·워크플로별 연속 실패, 치명/주의/소음 분류)
- 알림 상태: data/ci_history/alerts.json (같은 장애는 한 번만 알림, 복구되면 해제)
- RULE #75: 모든 수치는 GitHub API 응답을 센 실측값입니다. 못 읽은 저장소는 'unreadable'로 표시합니다.
- 비공개 저장소는 이 저장소(공개)에 이름·SHA·링크를 남기지 않고 결과·시각만 남깁니다.
"""
from __future__ import annotations

import argparse
import json
import os
import smtplib
import sys
import time
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "data/ci_history"
RUNS = OUT_DIR / "runs.jsonl"
SUMMARY = OUT_DIR / "summary.json"
ALERTS = OUT_DIR / "alerts.json"
OWNER = "pyw31337"
PRIVATE_REPOS = {"limery"}
KEEP_DAYS = 90

# 치명 기준 — 일시 오류·재시도 폭주(같은 커밋 재실행)는 치명이 아닙니다.
CRIT_MIN_STREAK = 3          # 같은 워크플로가 연속 N회 실패하고
CRIT_MIN_SPAN_H = 6          # 첫 실패 후 N시간 넘게 복구되지 않았을 때
COUNTED_EVENTS = {"schedule", "push", "workflow_dispatch"}  # PR 실행은 소음
FAIL = {"failure", "timed_out", "startup_failure"}


def load_repos() -> list[tuple[str, str]]:
    src = (ROOT / "scripts/collect_live_status.py").read_text(encoding="utf-8")
    ns: dict = {}
    start = src.index("REPOS = [")
    end = src.index("]\n", start) + 1
    exec(src[start:end], ns)  # noqa: S102 — 같은 저장소의 단일 진실 목록 재사용
    return ns["REPOS"]


def api(path: str, token: str | None):
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "letshub-ci-history"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    for attempt in range(3):
        try:
            with urlopen(Request("https://api.github.com" + path, headers=headers), timeout=20) as r:
                return json.loads(r.read().decode()), None
        except HTTPError as exc:
            if exc.code in (401, 403, 404) and token:
                token = None
                headers.pop("Authorization", None)
                continue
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


def parse(ts: str | None):
    try:
        return datetime.fromisoformat((ts or "").replace("Z", "+00:00"))
    except ValueError:
        return None


def load_runs() -> dict[str, dict]:
    rows: dict[str, dict] = {}
    if RUNS.is_file():
        for line in RUNS.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(line)
                rows[r["key"]] = r
            except (json.JSONDecodeError, KeyError):
                continue
    return rows


def collect(rows: dict[str, dict], token: str | None) -> tuple[int, dict[str, str]]:
    added, unreadable = 0, {}
    for repo, name in load_repos():
        private = repo in PRIVATE_REPOS
        data, err = api(f"/repos/{OWNER}/{repo}/actions/runs?per_page=100", token)
        if err or not isinstance(data, dict):
            unreadable[repo] = err or "invalid"
            continue
        for run in data.get("workflow_runs", []):
            if run.get("status") != "completed":
                continue
            attempt = run.get("run_attempt") or 1
            key = f"{repo}:{run['id']}:{attempt}"
            if key in rows:
                continue
            row = {
                "key": key, "repo": repo, "service": name,
                "conclusion": run.get("conclusion"), "event": run.get("event"),
                "branch": run.get("head_branch") if not private else None,
                "workflow": run.get("name") if not private else None,
                "sha": (run.get("head_sha") or "")[:7] if not private else None,
                "attempt": attempt, "created": run.get("created_at"), "updated": run.get("updated_at"),
                "url": run.get("html_url") if not private else None,
            }
            rows[key] = row
            added += 1
    cutoff = datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)
    for k in [k for k, r in rows.items() if (parse(r.get("updated")) or cutoff) < cutoff]:
        del rows[k]
    return added, unreadable


def classify(rows: dict[str, dict]) -> list[dict]:
    """서비스·워크플로별로 최신 실행부터 거슬러 올라가며 연속 실패를 센다."""
    groups: dict[tuple, list[dict]] = {}
    for r in rows.values():
        if r.get("event") not in COUNTED_EVENTS or r.get("conclusion") in (None, "cancelled", "skipped", "neutral"):
            continue
        groups.setdefault((r["repo"], r.get("workflow") or "(비공개)"), []).append(r)
    out = []
    now = datetime.now(timezone.utc)
    for (repo, wf), items in groups.items():
        items.sort(key=lambda r: r.get("updated") or "", reverse=True)
        streak = []
        for r in items:
            if r["conclusion"] in FAIL:
                streak.append(r)
            else:
                break
        last_ok = next((r for r in items if r["conclusion"] == "success"), None)
        if not streak:
            continue
        first_fail = parse(streak[-1].get("created"))
        span_h = round((now - first_fail).total_seconds() / 3600, 1) if first_fail else None
        shas = {r.get("sha") for r in streak if r.get("sha")}
        critical = len(streak) >= CRIT_MIN_STREAK and (span_h or 0) >= CRIT_MIN_SPAN_H
        out.append({
            "repo": repo, "service": streak[0]["service"], "workflow": wf if repo not in PRIVATE_REPOS else None,
            "severity": "critical" if critical else "warning" if len(streak) >= 2 else "noise",
            "streak": len(streak), "span_hours": span_h, "distinct_commits": len(shas) or None,
            "first_failed_at": streak[-1].get("created"), "last_failed_at": streak[0].get("updated"),
            "last_success_at": last_ok.get("updated") if last_ok else None,
            "latest_url": streak[0].get("url"), "incident_id": f"{repo}:{wf}:{streak[-1]['key']}",
            "latest_run_id": streak[0]["key"].split(":")[1],
        })
    out.sort(key=lambda x: ({"critical": 0, "warning": 1, "noise": 2}[x["severity"]], -x["streak"]))
    return out


HEAL_MAX_ATTEMPTS = 2        # 같은 장애에 자동 재실행은 최대 2회
HEAL_COOLDOWN_H = 3          # 재시도 간격
HEAL_SKIP = {"Quality supervisor", "Web quality", "Pipeline quality", "Deploy site to Pages", "pages-build-deployment", "Publish to GitHub Pages"}
HEAL_LOG = OUT_DIR / "heal_log.jsonl"


def gh_write(method: str, path: str, token: str, body: dict | None = None):
    req = Request("https://api.github.com" + path, method=method,
                  data=json.dumps(body).encode() if body is not None else None,
                  headers={"Accept": "application/vnd.github+json", "User-Agent": "letshub-ci-heal",
                           "Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read().decode() or "{}")
    except HTTPError as exc:
        return exc.code, {"error": exc.read().decode("utf-8", "ignore")[:200]}
    except (URLError, TimeoutError) as exc:
        return 0, {"error": str(exc)}


def log_heal(event: dict) -> None:
    event["at"] = datetime.now(timezone.utc).isoformat()
    with HEAL_LOG.open("a", encoding="utf-8") as f:
        f.write(json.dumps(event, ensure_ascii=False) + "\n")


def self_heal(incidents: list[dict], state: dict, token: str | None) -> dict:
    """1) 실패한 작업만 자동 재실행(일시 오류 복구)  2) 재실행으로 안 풀린 치명 장애는 허브 이슈로 승격
    3) 복구되면 이슈를 자동으로 닫는다. 코드 수정이 필요한 건 사람이/에이전트가 이슈를 보고 처리합니다."""
    heal = state.setdefault("heal", {})
    issues = state.setdefault("issues", {})
    live = {i["incident_id"]: i for i in incidents if i["severity"] in ("warning", "critical")}
    stats = {"reruns": 0, "escalated": 0, "closed": 0, "healed": 0}
    now = datetime.now(timezone.utc)
    # 복구 감지
    for iid in [k for k in heal if k not in live]:
        log_heal({"event": "healed", "incident": iid, "attempts": heal[iid].get("attempts", 0)})
        stats["healed"] += 1
        heal.pop(iid)
    for iid in [k for k in issues if k not in live]:
        if token and gh_write("PATCH", f"/repos/{OWNER}/lets/issues/{issues[iid]}", token, {"state": "closed", "state_reason": "completed"})[0] == 200:
            stats["closed"] += 1
        issues.pop(iid)
    if not token:
        return stats
    for iid, inc in live.items():
        h = heal.setdefault(iid, {"attempts": 0, "last_at": None})
        last = parse(h["last_at"])
        if (inc["workflow"] or "") in HEAL_SKIP:
            continue
        if h["attempts"] < HEAL_MAX_ATTEMPTS and (not last or now - last >= timedelta(hours=HEAL_COOLDOWN_H)):
            code, res = gh_write("POST", f"/repos/{OWNER}/{inc['repo']}/actions/runs/{inc['latest_run_id']}/rerun-failed-jobs", token)
            h["attempts"] += 1
            h["last_at"] = now.isoformat()
            log_heal({"event": "rerun", "incident": iid, "repo": inc["repo"], "http": code, "ok": code in (201, 204), "error": res.get("error")})
            stats["reruns"] += 1 if code in (201, 204) else 0
        elif inc["severity"] == "critical" and h["attempts"] >= HEAL_MAX_ATTEMPTS and iid not in issues:
            title = f"[CI 치명] {inc['service']} · {inc['workflow'] or '비공개 워크플로'} {inc['streak']}회 연속 실패"
            body = (f"자동 재실행 {h['attempts']}회로 복구되지 않아 코드·설정 수정이 필요한 장애입니다.\n\n"
                    f"- 서비스: {inc['service']} (`{inc['repo']}`)\n- 연속 실패: {inc['streak']}회 / {inc['span_hours']}시간째 미복구\n"
                    f"- 첫 실패: {inc['first_failed_at']}\n- 마지막 성공: {inc['last_success_at'] or '기록 없음'}\n"
                    f"- 최근 실행: {inc['latest_url'] or '(비공개 저장소)'}\n\n복구되면 이 이슈는 자동으로 닫힙니다. 이력: data/ci_history/")
            code, res = gh_write("POST", f"/repos/{OWNER}/lets/issues", token, {"title": title, "body": body})
            if code == 201:
                issues[iid] = res.get("number")
                stats["escalated"] += 1
                log_heal({"event": "escalated", "incident": iid, "issue": res.get("number")})
    return stats


def notify(text: str) -> list[str]:
    sent = []
    tg, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    hook = os.environ.get("DISCORD_WEBHOOK_URL") or os.environ.get("SLACK_WEBHOOK_URL")
    try:
        if tg and chat:
            body = json.dumps({"chat_id": chat, "text": text}).encode()
            urlopen(Request(f"https://api.telegram.org/bot{tg}/sendMessage", data=body, headers={"Content-Type": "application/json"}), timeout=10)
            sent.append("telegram")
        if hook:
            body = json.dumps({"text": text, "content": text}).encode()
            urlopen(Request(hook, data=body, headers={"Content-Type": "application/json"}), timeout=10)
            sent.append("webhook")
        host, user, pw, to = (os.environ.get(k) for k in ("ALERT_SMTP_HOST", "ALERT_SMTP_USER", "ALERT_SMTP_PASS", "ALERT_MAIL_TO"))
        if host and user and pw and to:
            msg = EmailMessage()
            msg["Subject"], msg["From"], msg["To"] = "[렛츠허브] 치명 장애 — 당장 수정 필요", user, to
            msg.set_content(text)
            with smtplib.SMTP_SSL(host, int(os.environ.get("ALERT_SMTP_PORT", "465")), timeout=20) as s:
                s.login(user, pw)
                s.send_message(msg)
            sent.append("email")
    except Exception as exc:  # 알림 실패가 수집을 막지 않게 한다 (RULE #79)
        print(f"alert send failed: {exc}", file=sys.stderr)
    return sent


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-alert", action="store_true")
    args = ap.parse_args()
    token = os.environ.get("LETS_STATUS_TOKEN") or os.environ.get("GITHUB_TOKEN")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = load_runs()
    added, unreadable = collect(rows, token)
    ordered = sorted(rows.values(), key=lambda r: r.get("updated") or "")
    RUNS.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in ordered), encoding="utf-8")

    incidents = classify(rows)
    crit = [i for i in incidents if i["severity"] == "critical"]
    try:
        state = json.loads(ALERTS.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        state = {"alerted": {}}
    alerted = state.setdefault("alerted", {})
    live_ids = {i["incident_id"] for i in crit}
    for iid in [k for k in alerted if k not in live_ids]:
        alerted.pop(iid)  # 복구됨 → 해제 (복구 알림은 보내지 않음)
    heal_token = os.environ.get("LETS_REMEDIATION_TOKEN") or token
    heal_stats = self_heal(incidents, state, heal_token) if not args.no_alert else {}
    fresh = [i for i in crit if i["incident_id"] not in alerted]
    sent = []
    if fresh and not args.no_alert:
        lines = [f"• {i['service']}{' / ' + i['workflow'] if i['workflow'] else ''}: {i['streak']}회 연속 실패, {i['span_hours']}시간째 복구 안 됨 {i['latest_url'] or ''}" for i in fresh[:10]]
        sent = notify("🚨 [렛츠허브] 당장 수정이 필요한 장애\n" + "\n".join(lines) + "\n이력: https://pyw31337.github.io/lets/monitor.html")
        now_iso = datetime.now(timezone.utc).isoformat()
        for i in fresh:
            alerted[i["incident_id"]] = {"at": now_iso, "sent": sent}
    ALERTS.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    since = datetime.now(timezone.utc) - timedelta(hours=24)
    last24 = [r for r in rows.values() if (parse(r.get("updated")) or since) >= since]
    summary = {
        "schema_version": "1.0.0", "generated_at": datetime.now(timezone.utc).isoformat(),
        "criteria": {"critical": f"같은 워크플로 연속 {CRIT_MIN_STREAK}회 실패 + {CRIT_MIN_SPAN_H}시간 이상 미복구 (schedule/push/수동 실행만)",
                     "warning": "연속 2회 실패", "noise": "단발 실패·PR 실행·취소는 알리지 않음"},
        "totals": {"runs_tracked": len(rows), "added_this_run": added,
                   "failed_24h": sum(1 for r in last24 if r["conclusion"] in FAIL),
                   "success_24h": sum(1 for r in last24 if r["conclusion"] == "success"),
                   "critical": len(crit), "warning": sum(1 for i in incidents if i["severity"] == "warning")},
        "unreadable_repos": unreadable, "incidents": incidents, "alerts_sent": sent, "self_heal": heal_stats,
        "open_escalations": len(state.get("issues", {})),
    }
    SUMMARY.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({**summary["totals"], "unreadable": len(unreadable), "alerts_sent": sent, "self_heal": heal_stats}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
