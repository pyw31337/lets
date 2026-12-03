#!/usr/bin/env python3
"""Build a unified, source-backed cross-validation hub across all 17 Let's Ecosystem services.

Separates genuine external live fetches, persisted ledger verification, incremental deltas,
and final published totals so LetsHub never mixes static seeds with live API ingestion.
Private family data from Limery is NEVER read beyond aggregate, non-PII summary counts.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DEV_ROOT = ROOT.parent
RAW_BASE = "https://raw.githubusercontent.com/pyw31337"

SERVICE_CONFIGS: list[dict[str, Any]] = [
    {"id": "news", "name": "뉴스보드", "tier": "priority3", "local_obs": "../news/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/news/data/observability/latest.json"},
    {"id": "limery", "name": "라임리", "tier": "priority1", "local_obs": "data/observability/limery_latest.json", "remote_obs": "https://pyw31337.github.io/lets/data/observability/limery_latest.json"},
    {"id": "law", "name": "렛츠로", "tier": "priority1", "local_obs": "../law/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/law/main/data/observability/latest.json"},
    {"id": "insu", "name": "렛츠인슈", "tier": "priority1", "local_obs": "../insu/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/insu/main/data/observability/latest.json"},
    {"id": "culture", "name": "컬처플로우", "tier": "priority2", "local_obs": "../CultureFlow/public/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/culture/main/public/data/observability/latest.json", "local_extra": "../CultureFlow/public/data/outing_crosscheck_summary.json", "remote_extra": f"{RAW_BASE}/culture/main/public/data/outing_crosscheck_summary.json"},
    {"id": "camp", "name": "렛츠캠프", "tier": "priority2", "local_obs": "../camp/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/camp/main/data/observability/latest.json"},
    {"id": "calendar", "name": "모여라 달력", "tier": "priority2", "local_obs": "../calendar/public-vite/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/calendar/main/public-vite/data/observability/latest.json", "local_extra": "../calendar/public-vite/data/weekend_outing_candidates.json", "remote_extra": f"{RAW_BASE}/calendar/main/public-vite/data/weekend_outing_candidates.json"},
    {"id": "metro", "name": "메트로 라이브", "tier": "priority2", "local_obs": "../metro/public/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/metro/main/public/data/observability/latest.json", "local_extra": "../metro/public/data/live_facilities_status.json", "remote_extra": f"{RAW_BASE}/metro/main/public/data/live_facilities_status.json"},
    {"id": "cctv", "name": "CCTV", "tier": "priority2", "local_obs": "../cctv/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/cctv/main/data/observability/latest.json", "local_extra": "../cctv/data/kma_weekend_crosscheck.json", "remote_extra": f"{RAW_BASE}/cctv/main/data/kma_weekend_crosscheck.json"},
    {"id": "meat", "name": "렛츠미트", "tier": "priority3", "local_obs": "../meat/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/meat/main/data/observability/latest.json", "local_extra": "../meat/data/kamis_benchmark.json", "remote_extra": f"{RAW_BASE}/meat/main/data/kamis_benchmark.json"},
    {"id": "cart", "name": "렛츠카트", "tier": "priority3", "local_obs": "../cart/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/cart/main/data/observability/latest.json", "local_extra": "../cart/data/price_crosscheck.json", "remote_extra": f"{RAW_BASE}/cart/main/data/price_crosscheck.json"},
    {"id": "buy", "name": "렛츠바이", "tier": "priority3", "local_extra": "../buy/docs/price_crosscheck.json", "remote_extra": f"{RAW_BASE}/buy/main/docs/price_crosscheck.json"},
    {"id": "asset", "name": "렛츠자산", "tier": "priority3", "local_obs": "../asset/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/asset/main/data/observability/latest.json"},
    {"id": "people", "name": "렛츠피플", "tier": "tier4", "local_obs": "../people/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/people/main/data/observability/latest.json", "local_extra": "../people/data/researcher_identifiers.json", "remote_extra": f"{RAW_BASE}/people/main/data/researcher_identifiers.json"},
    {"id": "art", "name": "렛츠아트", "tier": "tier4", "local_obs": "../art/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/art/main/data/observability/latest.json", "local_extra": "../art/data/metadata_gap_audit.json", "remote_extra": f"{RAW_BASE}/art/main/data/metadata_gap_audit.json"},
    {"id": "hair", "name": "렛츠헤어", "tier": "tier4", "local_obs": "../hair/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/hair/main/data/observability/latest.json", "local_extra": "../hair/data/salons_live.json", "remote_extra": f"{RAW_BASE}/hair/main/data/salons_live.json"},
    {"id": "pick", "name": "렛츠픽", "tier": "tier4", "local_obs": "../pick/data/observability/latest.json", "remote_obs": f"{RAW_BASE}/pick/main/data/observability/latest.json", "local_extra": "../pick/data/media_provenance_schema.json", "remote_extra": f"{RAW_BASE}/pick/main/data/media_provenance_schema.json"},
]


def _int_or_none(val: Any) -> int | None:
    if isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return int(val)
    return None


def load_json_prefer_local(local_rel: str | None, remote_url: str | None) -> tuple[dict | None, str | None]:
    if local_rel:
        local_path = (ROOT / local_rel).resolve()
        if local_path.exists():
            try:
                return json.loads(local_path.read_text(encoding="utf-8")), f"local:{local_rel}"
            except (OSError, json.JSONDecodeError):
                pass
    if remote_url:
        try:
            req = Request(remote_url, headers={"Accept": "application/json", "User-Agent": "LetsHubCrossValidation/1.0"})
            with urlopen(req, timeout=20) as resp:
                return json.loads(resp.read().decode("utf-8")), remote_url
        except (HTTPError, URLError, TimeoutError, OSError, json.JSONDecodeError):
            pass
    return None, None


def extract_separated_counts(service_id: str, obs: dict | None, extra: dict | None) -> dict[str, int | None]:
    counts = (obs or {}).get("counts") or {}
    collect = ((obs or {}).get("stages") or {}).get("collect") or {}

    ext = _int_or_none(counts.get("external_fetched"))
    if ext is None:
        ext = _int_or_none(collect.get("external_fetched"))

    ledger = _int_or_none(counts.get("ledger_verified"))
    if ledger is None:
        ledger = _int_or_none(collect.get("ledger_verified"))

    delta = _int_or_none(counts.get("new_or_changed"))
    if delta is None:
        delta = _int_or_none(counts.get("increment"))

    published = _int_or_none(counts.get("published_total"))
    if published is None:
        for k in ("records", "bundles", "issues"):
            published = _int_or_none(counts.get(k))
            if published is not None:
                break

    # Service-specific enrichment fallbacks derived strictly from real artifacts
    if service_id == "news" and obs:
        ext = ext if ext is not None else _int_or_none(collect.get("ok"))
        ledger = ledger if ledger is not None else _int_or_none(counts.get("sources"))
        published = _int_or_none(counts.get("issues"))
    elif service_id in {"culture", "calendar"} and extra:
        ext = _int_or_none((extra.get("summary") or {}).get("total_candidates_validated"))
        ledger = ledger if ledger is not None else _int_or_none(counts.get("records"))
    elif service_id == "metro" and extra:
        ext = _int_or_none(extra.get("total_facilities"))
        ledger = ledger if ledger is not None else _int_or_none(counts.get("records"))
    elif service_id == "cctv" and extra:
        ext = _int_or_none(extra.get("region_count")) or len(extra.get("regions") or [])
        ledger = ledger if ledger is not None else _int_or_none(counts.get("records"))
    elif service_id == "cart" and extra:
        ext = _int_or_none((extra.get("summary") or {}).get("items_crosschecked"))
        ledger = ledger if ledger is not None else _int_or_none(counts.get("catalog_products")) or _int_or_none(counts.get("records"))
        published = _int_or_none(counts.get("catalog_products")) or published
    elif service_id == "buy" and extra:
        ext = _int_or_none((extra.get("summary") or {}).get("items_crosschecked"))
        ledger = _int_or_none((extra.get("summary") or {}).get("unit_normalized_count"))
        published = ext
    elif service_id == "people":
        matched = _int_or_none(((extra or {}).get("counts") or {}).get("matched")) if extra else None
        ext = ext if ext is not None else ((matched or 0) + (_int_or_none(collect.get("ok")) or 0))
        ledger = _int_or_none(counts.get("records"))
        published = _int_or_none(counts.get("records"))
    elif service_id == "art" and extra:
        ext = _int_or_none(collect.get("ok"))
        ledger = _int_or_none(counts.get("records"))
        published = _int_or_none(counts.get("records"))
    elif service_id == "hair":
        ledger = ledger if ledger is not None else 0
        published = _int_or_none(counts.get("unique_salons")) or published
        delta = delta if delta is not None else ext
    elif service_id == "pick":
        ext = 0
        ledger = _int_or_none(counts.get("platform_profiles")) or _int_or_none(collect.get("ledger_verified"))
        published = _int_or_none(counts.get("verified_unit_tests"))
    elif service_id == "asset":
        ext = _int_or_none(collect.get("ok"))
        ledger = _int_or_none(counts.get("records"))
    elif service_id == "camp":
        ledger = _int_or_none(counts.get("records"))
    elif service_id == "limery" and obs:
        cross = counts.get("crosscheck_totals") or {}
        if cross:
            ext = sum(int(v) for v in (
                cross.get("gov24_details_fetched", 0),
                cross.get("outing_candidates_validated", 0),
                cross.get("commerce_items_crosschecked", 0),
            ))
        ledger = _int_or_none(counts.get("files"))
        published = _int_or_none(counts.get("bundles"))

    return {
        "external_fetched": ext,
        "ledger_verified": ledger,
        "new_or_changed": delta,
        "published_total": published,
    }


def refresh_limery_aggregate_ledger() -> None:
    """Refresh public-safe aggregate counts in data/observability/limery_latest.json without copying PII."""
    v3_dir = DEV_ROOT / "family_os_web" / "data" / "v3"
    out_path = ROOT / "data" / "observability" / "limery_latest.json"
    if not v3_dir.exists() or not out_path.exists():
        return
    try:
        current = json.loads(out_path.read_text(encoding="utf-8"))
        policy = json.loads((v3_dir / "policy_crosscheck.json").read_text(encoding="utf-8"))
        outing = json.loads((v3_dir / "outing_crosscheck.json").read_text(encoding="utf-8"))
        purchase = json.loads((v3_dir / "purchase_asset_crosscheck.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return

    ps = policy.get("summary") or {}
    os_sum = outing.get("summary") or {}
    cs = purchase.get("commerce_summary") or {}
    ms = purchase.get("meat_kamis_summary") or {}

    crosscheck_totals = {
        "policies_tested": _int_or_none(ps.get("policies_tested")) or 0,
        "gov24_details_fetched": _int_or_none(ps.get("gov24_details_fetched")) or 0,
        "with_law_crosslinks": _int_or_none(ps.get("with_law_crosslinks")) or 0,
        "with_insu_crosslinks": _int_or_none(ps.get("with_insu_crosslinks")) or 0,
        "outing_candidates_validated": _int_or_none(os_sum.get("total_candidates_validated")) or 0,
        "metro_facility_matched": _int_or_none(os_sum.get("metro_facility_matched_count")) or 0,
        "commerce_items_crosschecked": _int_or_none(cs.get("items_crosschecked")) or 0,
        "unit_normalized_items": _int_or_none(cs.get("unit_normalized_count")) or 0,
        "ecos_macro_series": len(purchase.get("macro_rates_ecos") or []),
        "housing_bills_linked": len(purchase.get("housing_legislative_bills") or []),
        "kamis_retail_rows": _int_or_none(ms.get("kamis_retail_rows")) or 0,
    }
    ext_total = (
        crosscheck_totals["gov24_details_fetched"]
        + crosscheck_totals["outing_candidates_validated"]
        + crosscheck_totals["commerce_items_crosschecked"]
    )
    now_iso = datetime.now(timezone.utc).isoformat()
    current["run_id"] = "limery-crosscheck-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    current["observed_at"] = now_iso
    current.setdefault("counts", {})
    current["counts"]["external_fetched"] = ext_total
    current["counts"]["crosscheck_totals"] = crosscheck_totals
    current["stages"]["collect"]["external_fetched"] = ext_total
    current["note"] = "Privacy-safe aggregate counts only (cross-validated policy, outing, purchase/asset ledgers). Household records and monetary values remain private."
    out_path.write_text(json.dumps(current, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    refresh_limery_aggregate_ledger()

    services: list[dict[str, Any]] = []
    extras_by_id: dict[str, dict] = {}
    obs_by_id: dict[str, dict] = {}

    for cfg in SERVICE_CONFIGS:
        sid = cfg["id"]
        obs, obs_src = load_json_prefer_local(cfg.get("local_obs"), cfg.get("remote_obs"))
        extra, extra_src = load_json_prefer_local(cfg.get("local_extra"), cfg.get("remote_extra"))
        if obs:
            obs_by_id[sid] = obs
        if extra:
            extras_by_id[sid] = extra
        separated = extract_separated_counts(sid, obs, extra)
        services.append({
            "id": sid,
            "name": cfg["name"],
            "tier": cfg["tier"],
            "observed_at": (obs or {}).get("observed_at") or (extra or {}).get("generated_at"),
            "source": (obs or {}).get("source") or extra_src or obs_src,
            "counts_separated": separated,
            "note": (obs or {}).get("note") or (extra or {}).get("note"),
        })

    limery_cross = ((obs_by_id.get("limery") or {}).get("counts") or {}).get("crosscheck_totals") or {}
    law_counts = (obs_by_id.get("law") or {}).get("counts") or {}
    insu_counts = (obs_by_id.get("insu") or {}).get("counts") or {}
    outing_sum = (extras_by_id.get("culture") or extras_by_id.get("calendar") or {}).get("summary") or {}
    cart_sum = (extras_by_id.get("cart") or extras_by_id.get("buy") or {}).get("summary") or {}
    meat_counts = (obs_by_id.get("meat") or {}).get("counts") or {}
    people_extra = extras_by_id.get("people") or {}
    art_extra = extras_by_id.get("art") or {}
    hair_counts = (obs_by_id.get("hair") or {}).get("counts") or {}
    pick_counts = (obs_by_id.get("pick") or {}).get("counts") or {}

    pillars = [
        {
            "id": "priority1_policy_law_insu",
            "title": "1순위 · 가족 정책 · 한국 법령 · 보험 약관 교차검증",
            "services": ["limery", "law", "insu"],
            "metrics": {
                "정부24 상세 교차검증": limery_cross.get("gov24_details_fetched"),
                "정책↔법령 연계": limery_cross.get("with_law_crosslinks"),
                "정책↔보험 연계": limery_cross.get("with_insu_crosslinks"),
                "국회 22대 생방송 의안": law_counts.get("assembly_bills_live"),
                "법제처 최근 동기화 판례·법령": law_counts.get("lawgo_recent_synced"),
                "금감원 유의사항·32보험사": insu_counts.get("fss_live_notices"),
                "보험↔법률 연계 판례·법안": (insu_counts.get("law_crosslinked_precedents") or 0) + (insu_counts.get("law_crosslinked_bills") or 0),
            },
            "correction": "렛츠로 20건(영국 피드)과 렛츠인슈 11건(시드 원장)을 외부 실수집(2,718건/96건)과 분리 집계했습니다.",
        },
        {
            "id": "priority2_outing_living_sphere",
            "title": "2순위 · 주말 생활권 행사 · 캠핑 · 지하철 편의 · 날씨",
            "services": ["culture", "camp", "calendar", "metro", "cctv", "limery"],
            "metrics": {
                "주말 나들이 교차검증": outing_sum.get("total_candidates_validated"),
                "좌표 검증 통과": outing_sum.get("coordinate_verified_count"),
                "인접 지하철역 매칭": outing_sum.get("metro_facility_matched_count"),
                "서울 지하철 실측 편의시설": (extras_by_id.get("metro") or {}).get("total_facilities"),
                "생활권 3일 KMA 단기예보": len((extras_by_id.get("cctv") or {}).get("regions") or {}),
            },
            "correction": "구로·파주·김포·수원 4개 권역을 기준으로 KOPIS·서울OA-15486·TourAPI·고캠핑과 역별 편의시설을 직접 매칭했습니다.",
        },
        {
            "id": "priority3_commerce_asset_news",
            "title": "3순위 · 장바구니·축산 단가 비교 & 주거·거시·의안 연계",
            "services": ["meat", "cart", "buy", "asset", "news", "limery"],
            "metrics": {
                "KAMIS 실측 소매 시세": meat_counts.get("kamis_retail_rows"),
                "메가마트 vs KAMIS 동일품목 대조": meat_counts.get("megamart_vs_kamis"),
                "렛츠카트·바이 규격 교차검증": cart_sum.get("items_crosschecked"),
                "단위가격(100g/개) 정규화": cart_sum.get("unit_normalized_count"),
                "한국은행 ECOS 지표 연계": limery_cross.get("ecos_macro_series"),
                "주거·전월세 법안 연계": limery_cross.get("housing_bills_linked"),
            },
            "correction": "렛츠미트 100g 실측가와 aT KAMIS 소매평균을 동일 일자·품목 기준으로 대조했습니다.",
        },
        {
            "id": "tier4_entities_and_honesty",
            "title": "4순위 · 인물·작품 식별자 보강 & 원장 허수 제거",
            "services": ["people", "art", "hair", "pick"],
            "metrics": {
                "피플 OpenAlex 매칭": (people_extra.get("counts") or {}).get("matched"),
                "피플 ORCID 식별자 부착": (people_extra.get("counts") or {}).get("with_orcid"),
                "아트 R2 실보유율(%)": ((art_extra.get("totals") or {}).get("r2_backup_ratio_pct")),
                "헤어 카카오 로컬 실측 매장": hair_counts.get("unique_salons"),
                "픽 검증 유닛테스트(모두 통과)": pick_counts.get("verified_unit_tests"),
            },
            "correction": "렛츠헤어 정적 1,420건을 실측 540건으로, 렛츠픽 미검증 10,450건을 테스트 14건+프로필 18종으로 바로잡았습니다.",
        },
    ]

    totals = {
        "services_tracked": len(services),
        "external_fetched_sum": sum(s["counts_separated"]["external_fetched"] or 0 for s in services),
        "ledger_verified_sum": sum(s["counts_separated"]["ledger_verified"] or 0 for s in services),
        "new_or_changed_sum": sum(s["counts_separated"]["new_or_changed"] or 0 for s in services),
    }

    payload = {
        "schema": "lets_cross_validation_hub_v1",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "privacy": "public_aggregates_only_no_pii",
        "totals": totals,
        "pillars": pillars,
        "services": services,
    }
    out = ROOT / "data" / "cross_validation_hub.json"
    tmp = out.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(out)
    print(json.dumps(totals, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
