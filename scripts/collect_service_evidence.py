#!/usr/bin/env python3
"""Read public artifacts and materialize reproducible content checks for LetsHub."""
import csv
import html
import json
import math
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import StringIO
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
RAW = "https://raw.githubusercontent.com/pyw31337/"
LIMIT = 20 * 1024 * 1024
DATA = {
    "news": ("뉴스 사건 품질", "news/data/event_quality.json", "issues", "id"),
    "culture": ("문화 행사 원본", "culture/main/public/data/performances.json", "", "id"),
    "pick": ("확장 프로그램 배포본", "pick/main/manifest.json", None, None),
    "hair": ("미용실 서비스 설명", "hair/main/README.md", None, None),
    "meat": ("가격 이력", "meat/main/history/prices.csv", "", None),
    "cart": ("규격별 상품 카탈로그", "cart/main/data/catalog.json", "products", "id"),
    "camp": ("캠핑 수집 통계", "camp/main/camping-atlas/public/data/collect-stats.json", "sources", "id"),
    "cctv": ("공식 운영 카메라 카탈로그", "cctv/main/cctv_data.json", "", "id"),
    "metro": ("수도권 역 목록", "metro/main/public/data/capitalStations.json", "", None),
    "calendar": ("모여라 달력 공개 문화 일정", "calendar/main/public-vite/data/culture-performances.json", "items", "id"),
    "law": ("보관된 국내 판례 목록", "law/main/data/precedents_db.json", "precedents", "case_number"),
    "insu": ("보관된 보험 주제 목록", "insu/main/data/policy_terms_db.json", "policies", "topic"),
    "people": ("위키백과 공개 인물 원본", "people/main/data/raw/wikipedia_south_korean_politicians.json", "records", "pageid"),
    "asset": ("한국 GDP 원본 스냅숏", "asset/main/data/raw/world_bank_kr_gdp.json", "records", "date"),
    "art": ("작품 도슨트 등록부", "art/main/data/artwork_video_docent_registry.json", None, None),
    "buy": ("구매 확장 프로그램 배포본", "buy/main/extension/manifest.json", None, None),
    "limery": ("라임리 공개 보관 집계", "https://pyw31337.github.io/lets/data/observability/limery_latest.json", None, None),
}
EXTRA = {
    "cctv_cache": "cctv/main/data/cache_status.json",
    "museum": "https://raw.githubusercontent.com/art-institute-of-chicago/api-data/main/getting-started/someArtworks.csv",
    "world_bank": "https://api.worldbank.org/v2/country/KOR/indicator/NY.GDP.MKTP.CD?format=json&per_page=100",
}


def fetch(path):
    if path == DATA["limery"][1] and (ROOT / "data/observability/limery_latest.json").exists():
        return json.loads((ROOT / "data/observability/limery_latest.json").read_text(encoding="utf-8")), None
    limit = 48 * 1024 * 1024 if path == DATA["culture"][1] else LIMIT
    url = path if path.startswith("https://") else RAW + path
    try:
        request = Request(url, headers={"User-Agent": "LetsHubEvidence/1.0 (https://github.com/pyw31337/lets)"})
        with urlopen(request, timeout=18) as response:
            raw = response.read(limit + 1)
        if len(raw) > limit:
            return None, "파일 한도 초과"
        if url.endswith(".md"):
            return raw.decode("utf-8"), None
        if url.endswith(".csv"):
            return list(csv.DictReader(StringIO(raw.decode("utf-8-sig")))), None
        return json.loads(raw), None
    except HTTPError as exc:
        return None, f"HTTP {exc.code}"
    except (URLError, TimeoutError, OSError, ValueError):
        return None, "응답 또는 파일 형식 확인 필요"


def display_text(value):
    return " ".join(str(value or "").split())


def comparison_key(text):
    decoded = html.unescape(html.unescape(text))
    return "".join(char for char in unicodedata.normalize("NFKC", decoded).casefold() if char.isalnum())


def review_text(field, key, left, right, reason=None):
    return {"id": key, "title": left.get("title") or right.get("title"),
            "upstream": display_text(left.get(field))[:180], "calendar": display_text(right.get(field))[:180],
            "reason": reason}


def venue_reason(upstream, calendar, left_link, right_link):
    if not upstream or not calendar:
        return "장소 누락"
    if not left_link or left_link != right_link:
        return "예매 링크 확인 필요"
    if len(upstream) > 100 and len(calendar) <= 60 and re.search(r"티켓|예매|매표소|입장", upstream):
        return "컬처플로우 예매 안내 혼입"
    return "동일 예매 링크의 장소 상세 확인"


def compare_culture(original, downstream):
    def date(value):
        match = re.match(r"^(\d{4})[.\-](\d{2})[.\-](\d{2})", str(value or ""))
        return "-".join(match.groups()) if match else ""

    a = {row["id"]: row for row in original if row.get("id")}
    b = {row["id"]: row for row in downstream if row.get("id")}
    common = a.keys() & b.keys()
    title_format = venue_format = day = dates_compared = 0
    date_reviews, title_reviews, venue_reviews = [], [], []
    for key in sorted(common):
        left, right = a[key], b[key]
        for field, reviews in (("title", title_reviews), ("venue", venue_reviews)):
            upstream, calendar = display_text(left.get(field)), display_text(right.get(field))
            if upstream.casefold() == calendar.casefold():
                continue
            normalized = comparison_key(upstream)
            if normalized and normalized == comparison_key(calendar):
                if field == "title":
                    title_format += 1
                else:
                    venue_format += 1
                continue
            reason = venue_reason(upstream, calendar, left.get("link"), right.get("link")) if field == "venue" else "제목 원문 확인"
            reviews.append(review_text(field, key, left, right, reason))
        before, after = date(left.get("startDate") or left.get("date")), date(right.get("startDate"))
        if before and after:
            dates_compared += 1
            if before != after:
                day += 1
                if len(date_reviews) < 10:
                    date_reviews.append({"id": key, "title": left.get("title") or right.get("title"),
                                         "upstream": before, "calendar": after})
    return {
        "title": "컬처플로우 → 모여라 달력",
        "detail": "공통 행사 ID의 제목·장소·시작일을 대조했습니다. 장소 상세는 같은 예매 링크라도 원문을 확인합니다.",
        "metrics": {"공통 행사 ID": len(common), "컬처플로우에만 있는 ID": len(a.keys() - b.keys()),
                    "모여라 달력에만 있는 ID": len(b.keys() - a.keys()), "제목 표기 차이": title_format,
                    "제목 확인 필요": len(title_reviews), "장소 표기 차이": venue_format,
                    "장소 확인 필요": len(venue_reviews), "시작일 비교 가능": dates_compared, "시작일 차이": day},
        "services": ["culture", "calendar"], "dateReviews": date_reviews,
        "titleReviews": title_reviews, "venueReviews": venue_reviews,
    }


def compare_world_bank(saved, live):
    def values(rows):
        return {row["date"]: row["value"] for row in rows if row.get("date") and isinstance(row.get("value"), (int, float))}

    a, b = values(saved), values(live)
    common = a.keys() & b.keys()
    different = [year for year in sorted(common) if not math.isclose(a[year], b[year], rel_tol=1e-9)]
    return {"title": "렛츠자산 ↔ 세계은행 한국 GDP",
            "detail": "같은 지표의 연도별 값을 공식 API와 대조했습니다. 차이가 있는 연도는 원천 정정 검토 대상입니다.",
            "metrics": {"공통 연도": len(common), "값이 달라진 연도": len(different), "공식 원천에만 있는 연도": len(b.keys() - a.keys())},
            "services": ["asset"], "source": EXTRA["world_bank"], "differentYears": different}


def main():
    registry = json.loads((ROOT / "data/observability/source_registry.json").read_text())["sources"]
    requests = {name: data[1] for name, data in DATA.items()}
    requests.update(EXTRA)
    requests.update({f"ledger:{name}": url for name, url in registry.items() if name != "limery"})
    with ThreadPoolExecutor(max_workers=5) as workers:
        results = dict(zip(requests, workers.map(fetch, requests.values())))
    services = {}
    for name, (label, path, key, identity) in DATA.items():
        payload, error = results[name]
        row = {"label": label, "url": path if path.startswith("https://") else RAW + path,
               "status": "확인" if not error else "확인 대기", "metrics": {}, "error": error}
        ledger, ledger_error = results.get(f"ledger:{name}", (payload if name == "limery" else None, None))
        if isinstance(ledger, dict):
            ledger_counts = ledger.get("counts") or {}
            collect_stage = (ledger.get("stages") or {}).get("collect") or {}
            row["ledger"] = {
                "source": ledger.get("source"),
                "observed_at": ledger.get("observed_at"),
                "external_fetched": ledger_counts.get("external_fetched") if isinstance(ledger_counts.get("external_fetched"), int) else collect_stage.get("external_fetched"),
                "ledger_verified": ledger_counts.get("ledger_verified") if isinstance(ledger_counts.get("ledger_verified"), int) else collect_stage.get("ledger_verified"),
                "new_or_changed": ledger_counts.get("increment") if isinstance(ledger_counts.get("increment"), int) else None,
                "published_total": ledger_counts.get("published_total") if isinstance(ledger_counts.get("published_total"), int) else None,
            }
            for label_key, metric_key in (
                ("외부 실수집", "external_fetched"),
                ("원장 확인", "ledger_verified"),
                ("신규·변경", "new_or_changed"),
                ("최종 발행", "published_total"),
            ):
                if isinstance(row["ledger"].get(metric_key), int):
                    row["metrics"][label_key] = row["ledger"][metric_key]
            if name == "law":
                for label_key, metric_key in (
                    ("국회 의안 원장 확인", "assembly_archive_verified"),
                    ("국회 의안 게시", "assembly_bills_retained"),
                    ("국회 의안 동기화 상태", "assembly_attempt_status"),
                ):
                    value = ledger_counts.get(metric_key)
                    if value is not None:
                        row["metrics"][label_key] = {"mirrored": "반영 완료", "unchanged": "변경 없음", "failed": "직전 정상본 유지", "skipped": "동기화 대기"}.get(value, value)
        elif ledger_error:
            row["ledgerError"] = ledger_error
        if payload is not None:
            rows = payload if key == "" else payload.get(key) if key and isinstance(payload, dict) else None
            if isinstance(rows, list):
                row["metrics"]["받은 행"] = len(rows)
                if identity:
                    ids = [item.get(identity) for item in rows if isinstance(item, dict) and item.get(identity)]
                    row["metrics"]["식별자 없음"] = len(rows) - len(ids)
                    row["metrics"]["중복 식별자"] = len(ids) - len(set(ids))
            elif key is not None:
                row.update(status="확인 대기", error="예상 목록 형식과 다릅니다")
            if name == "art" and isinstance(payload, dict):
                row["metrics"]["도슨트 등록 작품"] = len(payload)
            if name in {"pick", "buy"} and isinstance(payload, dict):
                row["metrics"]["배포 버전"] = payload.get("version")
            if name == "limery" and isinstance(payload, dict):
                row["metrics"].update({k: v for k, v in payload.get("counts", {}).items() if k in {"bundles", "files"} and type(v) is int})
        services[name] = row
    for name, note in {
        "pick": "확장 배포본(1.5.0) · 유닛테스트 14건 통과 및 18개 미디어 출처 스키마로 교체했습니다(미검증 10,450건 제외).",
        "hair": "카카오 로컬 API 실측 540개 미용실(수도권 12개 권역)로 교체했습니다(기존 정적 1,420건 대체).",
        "buy": "확장 배포 파일과 30개 품목 단위가격(22종 정규화) 교차검증을 확인했습니다. 개인 주문은 허용된 브라우저에서만 처리합니다.",
        "law": "국회 의안은 뉴스보드의 공식 원장에서 동기화합니다. 원장 확인 건수와 렛츠로 게시 건수를 각각 표시합니다.",
        "insu": "금감원 유의사항(28건)·32개 보험사(260개 문서)·법률 연계(68건)와 기존 시드(11건)를 분리 집계합니다.",
        "cctv": "카탈로그 등록과 KMA 4개 생활권 3일 단기예보·재생 캐시를 구분해 확인합니다.",
        "limery": "비공개 가족 자료를 제외한 정책 40건·나들이 62건·구매 30건 교차검증 공개 집계입니다.",
    }.items():
        services[name]["note"] = note
    checks = []
    culture, calendar = results["culture"][0], results["calendar"][0]
    if isinstance(culture, list) and isinstance(calendar, dict) and isinstance(calendar.get("items"), list):
        checks.append(compare_culture(culture, calendar["items"]))
    snapshot, world = results["asset"][0], results["world_bank"][0]
    if isinstance(snapshot, dict) and isinstance(snapshot.get("records"), list) and isinstance(world, list) and len(world) == 2 and isinstance(world[1], list):
        checks.append(compare_world_bank(snapshot["records"], world[1]))
    else:
        checks.append({"title": "렛츠자산 ↔ 세계은행 한국 GDP", "detail": results["world_bank"][1] or "원천 응답 확인 필요",
                       "metrics": {}, "source": EXTRA["world_bank"], "services": ["asset"]})
    museum, registry = results["museum"][0], results["art"][0]
    if isinstance(museum, list) and isinstance(registry, dict):
        official = next((item for item in museum if "The Old Guitarist" in item.values()), None)
        docent = registry.get("paint_picasso_guitarist")
        if official and docent:
            matches = all(any(term in str(value) for value in official.values()) and term in docent.get(field, "")
                          for term, field in (("The Old Guitarist", "artwork_title"), ("Pablo Picasso", "artist")))
            checks.append({"title": "렛츠아트 ↔ 시카고 미술관 작품 표본",
                           "detail": "공식 카탈로그와 도슨트에 기록된 작품의 영문 표제와 작가를 대조했습니다.",
                           "metrics": {"표본 일치": int(matches), "공식 작품": "The Old Guitarist", "작가": "Pablo Picasso"},
                           "services": ["art"], "source": "https://github.com/art-institute-of-chicago/api-data/blob/main/getting-started/someArtworks.csv"})
    cache = results["cctv_cache"][0]
    if isinstance(cache, dict) and isinstance(cache.get("z3"), dict):
        scopes = {"entries": "재생주소 캐시 항목", "expected_cctvips": "검사 대상 주소", "missing_cctvips": "누락 주소"}
        metrics = {label: cache["z3"][key] for key, label in scopes.items() if type(cache["z3"].get(key)) is int}
        checks.append({"title": "CCTV 카탈로그와 재생주소 캐시",
                       "detail": "카탈로그는 등록 카메라, 캐시는 해당 수집 범위의 주소를 셉니다. 단위와 범위가 다릅니다.",
                       "metrics": metrics, "services": ["cctv"], "source": RAW + EXTRA["cctv_cache"],
                       "observedAt": cache["z3"].get("fetched")})
    if all(row["status"] != "확인" for row in services.values()):
        raise RuntimeError("공개 근거를 받지 못해 기존 집계를 보존합니다")
    payload = {"generatedAt": datetime.now(timezone.utc).isoformat(), "services": services, "checks": checks}
    out = ROOT / "data/service_evidence.json"
    staged = out.with_suffix(".tmp")
    staged.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    staged.replace(out)


if __name__ == "__main__":
    main()
