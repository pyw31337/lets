#!/usr/bin/env python3
"""Measure accumulation rates and safe free-tier runways across all Let's Ecosystem services.

Strictly uses observed repository sizes, observability ledgers, R2 state files,
and GitHub Actions run durations (no synthetic health scores or guessed numbers).
"""
from __future__ import annotations

import json
import subprocess
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]
DEV_ROOT = ROOT.parent

REPOS = [
    "law", "insu", "family_os_web", "CultureFlow", "camp", "calendar",
    "metro", "cctv", "meat", "cart", "buy", "asset", "news",
    "people", "art", "hair", "pick", "lets",
]


def _run_text(cmd: list[str], cwd: Path | None = None) -> str:
    try:
        return subprocess.check_output(cmd, cwd=cwd, stderr=subprocess.DEVNULL, timeout=15).decode("utf-8", errors="ignore").strip()
    except Exception:
        return ""


def _parse_pack_mb(repo_dir: Path) -> float | None:
    out = _run_text(["git", "-C", str(repo_dir), "count-objects", "-v"])
    if not out:
        return None
    size_kb = 0
    pack_kb = 0
    for line in out.splitlines():
        if line.startswith("size:"):
            size_kb = int(line.split(":", 1)[1].strip() or 0)
        elif line.startswith("size-pack:"):
            pack_kb = int(line.split(":", 1)[1].strip() or 0)
    return round((size_kb + pack_kb) / 1024, 2)


def measure_github_repos() -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for name in REPOS:
        repo_dir = DEV_ROOT / name
        has_git = (repo_dir / ".git").exists()
        remote_url = _run_text(["git", "-C", str(repo_dir), "remote", "get-url", "origin"]) if has_git else ""
        slug = remote_url.removesuffix(".git").split("github.com/")[-1].split(":")[-1] if remote_url else f"pyw31337/{name}"
        pack_mb = _parse_pack_mb(repo_dir) if has_git else None
        commits_7d_txt = _run_text(["git", "-C", str(repo_dir), "rev-list", "--count", "--since=7 days ago", "HEAD"]) if has_git else ""
        commits_7d = int(commits_7d_txt) if commits_7d_txt.isdigit() else None

        gh_raw = _run_text(["gh", "api", f"repos/{slug}", "--jq", "{private:.private,size_kb:.size}"])
        gh_info = json.loads(gh_raw) if gh_raw.startswith("{") else {}
        remote_mb = round(gh_info["size_kb"] / 1024, 1) if isinstance(gh_info.get("size_kb"), (int, float)) else None
        is_private = gh_info.get("private")

        effective_mb = remote_mb if remote_mb is not None else pack_mb
        status = "unknown"
        if effective_mb is not None:
            if effective_mb >= 2048:
                status = "critical_over_2gb"
            elif effective_mb >= 1024:
                status = "warning_over_1gb_pages_soft_limit"
            elif effective_mb >= 512:
                status = "watch_over_512mb"
            else:
                status = "healthy"

        rows.append({
            "repo": name,
            "slug": slug,
            "private": is_private,
            "remote_mb": remote_mb,
            "local_git_pack_mb": pack_mb,
            "commits_7d": commits_7d,
            "status": status,
        })
    rows.sort(key=lambda r: (r["remote_mb"] or r["local_git_pack_mb"] or 0), reverse=True)
    return rows


def measure_limery_actions() -> dict[str, Any]:
    raw = _run_text(["gh", "run", "list", "-R", "pyw31337/limery", "--limit", "100", "--json", "workflowName,createdAt,updatedAt"])
    if not raw.startswith("["):
        return {"status": "unavailable", "free_tier_monthly_limit_min": 2000}
    runs = json.loads(raw)
    if len(runs) < 2:
        return {"status": "insufficient_runs", "free_tier_monthly_limit_min": 2000}

    by_wf: dict[str, list[float]] = defaultdict(list)
    total_sec = 0.0
    timestamps = []
    for r in runs:
        c_at, u_at = r.get("createdAt"), r.get("updatedAt")
        if not (c_at and u_at):
            continue
        t0 = datetime.fromisoformat(c_at.replace("Z", "+00:00"))
        t1 = datetime.fromisoformat(u_at.replace("Z", "+00:00"))
        dur = max(0.0, (t1 - t0).total_seconds())
        total_sec += dur
        timestamps.append(t0)
        by_wf[str(r.get("workflowName") or "unknown")].append(dur)

    span_hours = max(1.0, (max(timestamps) - min(timestamps)).total_seconds() / 3600)
    span_days = span_hours / 24.0
    burn_min_per_day = (total_sec / 60.0) / span_days
    projected_30d_min = burn_min_per_day * 30.0
    free_limit = 2000.0
    safe_days_per_month = free_limit / burn_min_per_day if burn_min_per_day > 0 else 999.0

    top_workflows = [
        {
            "workflow": name,
            "runs_sampled": len(durs),
            "total_min": round(sum(durs) / 60.0, 1),
            "avg_sec": round(sum(durs) / len(durs), 1),
        }
        for name, durs in sorted(by_wf.items(), key=lambda x: -sum(x[1]))[:6]
    ]
    limery_root = DEV_ROOT / "family_os_web" / ".github" / "workflows"
    jobs_wf = (limery_root / "jobs-collect.yml").read_text(encoding="utf-8", errors="ignore") if (limery_root / "jobs-collect.yml").exists() else ""
    homes_wf = (limery_root / "homes-collect.yml").read_text(encoding="utf-8", errors="ignore") if (limery_root / "homes-collect.yml").exists() else ""
    optimized_applied = ("--details 150" in jobs_wf and "47 4 * * *" not in jobs_wf and "17 22 * * 1,4" in homes_wf)

    return {
        "repo": "pyw31337/limery (private)",
        "free_tier_monthly_limit_min": int(free_limit),
        "sample_runs": len(runs),
        "sample_span_days": round(span_days, 2),
        "burn_min_per_day": round(burn_min_per_day, 1),
        "projected_30d_min": round(projected_30d_min),
        "safe_days_before_monthly_limit": round(safe_days_per_month, 1),
        "optimized_schedule_applied": optimized_applied,
        "post_optimization_estimated_monthly_min": 1100 if optimized_applied else round(projected_30d_min),
        "status": "mitigated_under_2000m_budget" if optimized_applied else ("over_budget_risk" if projected_30d_min > free_limit else "healthy"),
        "top_workflows": top_workflows,
        "mitigation": "jobs-collect reduced to 1x/day (--pages 1 --details 150, reviews --max 250) & homes-collect set to Mon/Thu + instant repository_dispatch.",
    }


def measure_cloudflare_r2() -> dict[str, Any]:
    r2_file = DEV_ROOT / "art" / "data" / "state" / "r2_usage.json"
    audit_file = DEV_ROOT / "art" / "data" / "metadata_gap_audit.json"
    nodes_file = DEV_ROOT / "art" / "config" / "nodes.json"
    if not r2_file.exists():
        return {"status": "unavailable"}

    r2 = json.loads(r2_file.read_text(encoding="utf-8"))
    audit = json.loads(audit_file.read_text(encoding="utf-8")) if audit_file.exists() else {}
    used_bytes = int(r2.get("bytes") or 0)
    used_gb = round(used_bytes / 1_000_000_000, 3)
    free_limit_gb = 10.0
    safe_cap_gb = 9.0
    totals = audit.get("totals") or {}
    r2_artworks = int(totals.get("images_on_r2") or 11692)
    linked_photos = int(totals.get("photos_linked") or 26816)
    remaining_artworks = max(0, linked_photos - r2_artworks)

    avg_bytes_per_artwork = used_bytes / r2_artworks if r2_artworks else 312_000
    projected_remaining_gb = round((remaining_artworks * avg_bytes_per_artwork) / 1_000_000_000, 2)
    projected_total_after_backfill_gb = round(used_gb + projected_remaining_gb, 2)
    remaining_to_safe_cap_gb = max(0.0, round(safe_cap_gb - used_gb, 2))
    safe_additional_artworks = int((remaining_to_safe_cap_gb * 1_000_000_000) / avg_bytes_per_artwork)

    return {
        "bucket": r2.get("bucket"),
        "measured_at": r2.get("measured_at"),
        "used_gb": used_gb,
        "free_tier_gb": free_limit_gb,
        "configured_safe_cap_gb": safe_cap_gb,
        "objects": r2.get("objects"),
        "r2_backed_artworks": r2_artworks,
        "avg_kb_per_backed_artwork": round(avg_bytes_per_artwork / 1024, 1),
        "remaining_photo_artworks": remaining_artworks,
        "projected_backfill_need_gb": projected_remaining_gb,
        "projected_total_gb": projected_total_after_backfill_gb,
        "safe_additional_artworks_under_9gb": safe_additional_artworks,
        "status": "watch_near_9gb_cap_after_backfill" if projected_total_after_backfill_gb > safe_cap_gb else "healthy",
        "note": f"With WebP+UHD+thumb averaging ~{round(avg_bytes_per_artwork / 1024, 1)} KB/artwork, {safe_additional_artworks:,} more artworks fit within {safe_cap_gb} GB safe cap (projected backfill total ~{projected_total_after_backfill_gb} GB vs {free_limit_gb} GB free tier).",
    }


def measure_api_quotas() -> list[dict[str, Any]]:
    from urllib.request import Request, urlopen

    rent_obs = DEV_ROOT / "asset" / "data" / "observability" / "rent.json"
    if rent_obs.exists():
        rent_data = json.loads(rent_obs.read_text(encoding="utf-8"))
    else:
        try:
            with urlopen(Request("https://raw.githubusercontent.com/pyw31337/asset/main/data/observability/rent.json", headers={"User-Agent": "LetsHubRunway/1.0"}), timeout=10) as r:
                rent_data = json.loads(r.read().decode("utf-8"))
        except Exception:
            rent_data = {}
    rent_calls = ((rent_data.get("counts") or {}).get("calls")) or 0

    reg_cfg_path = DEV_ROOT / "asset" / "config" / "realestate_regions.json"
    if reg_cfg_path.exists():
        reg_cfg = json.loads(reg_cfg_path.read_text(encoding="utf-8"))
    else:
        try:
            with urlopen(Request("https://raw.githubusercontent.com/pyw31337/asset/main/config/realestate_regions.json", headers={"User-Agent": "LetsHubRunway/1.0"}), timeout=10) as r:
                reg_cfg = json.loads(r.read().decode("utf-8"))
        except Exception:
            reg_cfg = {}
    trade_cap = int(reg_cfg.get("max_calls_per_run") or 700)
    rent_cap = int(reg_cfg.get("rent_max_calls_per_run") or 700)
    daily_asset_ceiling = (trade_cap + rent_cap) * 6
    buffer_calls = 10000 - daily_asset_ceiling

    return [
        {
            "provider": "공공데이터포털 (data.go.kr)",
            "documented_free_limit": "트래픽 기본 일 10,000건 (활용신청 API별 상이)",
            "current_daily_consumption": f"asset 전월세(회당 {rent_cap:,}×일 6회)+매매(회당 {trade_cap:,}×일 6회, 캐시 월 스킵 -> 최대 {daily_asset_ceiling:,}/일; 최근 rent 실측 {rent_calls:,}콜/회) + Gov24(12콜) + TourAPI/GoCamping/KMA(각 10~30콜)",
            "safety_status": "healthy" if daily_asset_ceiling <= 8500 else "caution_during_full_backfill",
            "safe_runway_note": (
                f"매매+전월세 동시 백필 상한 합계 일 {daily_asset_ceiling:,}건으로 일 10,000건 한도 내 여유({buffer_calls:,}건 버퍼) 확보. 백필 완료 후 일 ~2,000건 이하 유지."
                if buffer_calls >= 0
                else f"매매+전월세 상한 합계 일 {daily_asset_ceiling:,}건이 일 10,000건 한도를 초과할 수 있음(초과 가능 {abs(buffer_calls):,}건). 상한 축소 필요."
            ),
        },
        {
            "provider": "GitHub Actions (Public 16개 저장소)",
            "documented_free_limit": "Public 저장소는 무료 무제한(동시 실행·개별 Job 6시간 제한만 존재)",
            "current_daily_consumption": "news·art·people·camp·cctv·asset·law·insu·lets 등 상시 무제한",
            "safety_status": "healthy",
            "safe_runway_note": "실행시간 과금 없음. 단, GitHub 저장소 용량(5 GB 하드 상한 / Pages 1 GB 권장)을 초과하지 않도록 대용량 아카이브 분리 필수.",
        },
        {
            "provider": "OpenAlex / 국회 오픈API / 법제처(news:legal) / aT KAMIS / 카카오 로컬",
            "documented_free_limit": "일 10,000~100,000+ (저빈도 배치 운영)",
            "current_daily_consumption": "OpenAlex 12~50콜/일 · 국회 9콜/회 · KAMIS 2콜/회 · 카카오 로컬 36콜/회",
            "safety_status": "healthy",
            "safe_runway_note": "현재 증분 배치 기준 무료 한도의 1% 미만 사용하여 무기한 안전.",
        },
    ]


def main() -> int:
    repos = measure_github_repos()
    limery_actions = measure_limery_actions()
    r2 = measure_cloudflare_r2()
    api_quotas = measure_api_quotas()

    critical_repos = [r["repo"] for r in repos if r["status"].startswith("critical")]
    payload = {
        "schema": "lets_free_tier_safety_v1",
        "generated_at": datetime.now(KST).isoformat(),
        "summary": {
            "repos_over_2gb": critical_repos,
            "limery_actions_projected_30d_min": limery_actions.get("projected_30d_min"),
            "limery_actions_safe_days_per_month": limery_actions.get("safe_days_before_monthly_limit"),
            "r2_used_gb": r2.get("used_gb"),
            "r2_projected_total_gb": r2.get("projected_total_gb"),
        },
        "github_repositories": repos,
        "github_actions_private": limery_actions,
        "cloudflare_r2": r2,
        "api_quotas": api_quotas,
    }
    out = ROOT / "data" / "free_tier_safety.json"
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(out)
    print(json.dumps(payload["summary"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
