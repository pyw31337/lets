#!/usr/bin/env python3
"""렛츠 서비스 데이터 원장 (data ledger).

각 서비스가 실제로 화면에 쓰는 정본 파일을 하루 한 번 읽어 다음을 기록한다.
- 건수와 원천 기준 시각(신선도)
- 어제 대비 새로 생긴 항목·사라진 항목(식별자 집합 비교) → 누적되는지, 통째로 교체되는지
- 원문·상세 채움률(깊이) 같은 품질 지표
- 서비스 사이에서 같은 대상(사람·장소·작가·작곡가·회사)을 가리키는 연결 수(교차 연결)

설정한 목표치나 워크플로 성공 여부를 수집 건수로 바꾸지 않는다. 읽은 파일에서 센 값만 쓴다.
표준 라이브러리만 사용한다. 내려받기는 스레드 풀로 병렬 처리한다(호스트당 동시 연결 제한).
"""
from __future__ import annotations

import argparse, gzip, hashlib, io, json, math, os, re, sys, threading, time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

KST = timezone(timedelta(hours=9))
PAGES = "https://pyw31337.github.io"
RAW = "https://raw.githubusercontent.com/pyw31337"
API = "https://api.github.com/repos/pyw31337"
UA = "LetsDataLedger/1.0 (+https://github.com/pyw31337/lets)"
PER_HOST = 4
_host_locks: dict[str, threading.Semaphore] = defaultdict(lambda: threading.Semaphore(PER_HOST))

SOURCES = {
    # key: url
    "culture": f"{PAGES}/culture/data/performances.json",
    "culture_build": f"{PAGES}/culture/data/build-info.json",
    "calendar": f"{PAGES}/calendar/data/culture-performances.json",
    "camp_catalog": f"{PAGES}/camp/data/catalog.json",
    "camp": f"{PAGES}/camp/explore/data/campgrounds.json",
    "cctv": f"{PAGES}/cctv/data/boot.json",
    "people": f"{PAGES}/people/data/site.json",
    "people_index": f"{PAGES}/people/search-index.json",
    "insu": f"{PAGES}/insu/data/site/meta.json",
    "law": f"{PAGES}/law/data/archive/manifest.json",
    "law_analysis": f"{PAGES}/law/data/analysis/meta.json",
    "art": f"{PAGES}/art/data/v2/facets.json",
    "asset_market": f"{PAGES}/asset/data/market/snapshot.json",
    "asset_dart": f"{PAGES}/asset/data/intel/disclosures.json",
    "cart_deals": f"{PAGES}/cart/data/hotdeals/latest.json",
    "cart_catalog": f"{PAGES}/cart/data/catalog.json",
    "meat": f"{RAW}/meat/main/data/integrated_meat_analytics.json",
    "music": f"{PAGES}/music/data/playable_catalog.json.gz",
    "music_curation": f"{PAGES}/music/data/curation.json",
    "metro": f"{PAGES}/metro/data/master-subway.json",
    "news_home": f"{PAGES}/news/data/v4_home.json",
    "news_tree": f"{API}/news/git/trees/data?recursive=1",
}


def fetch(key: str, url: str, timeout: int = 120) -> dict:
    host = urlsplit(url).netloc
    headers = {"User-Agent": UA, "Accept-Encoding": "gzip"}
    tok = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if tok and host == "api.github.com":
        headers["Authorization"] = f"Bearer {tok}"
    t0 = time.perf_counter()
    with _host_locks[host]:
        for attempt in range(3):
            try:
                with urlopen(Request(url, headers=headers), timeout=timeout) as r:
                    raw = r.read()
                    if r.headers.get("Content-Encoding") == "gzip" or raw[:2] == b"\x1f\x8b":
                        raw = gzip.decompress(raw)
                    lm = r.headers.get("Last-Modified", "")
                break
            except Exception as e:  # noqa: BLE001 — 실패도 원장에 남긴다
                err = f"{type(e).__name__}: {str(e)[:160]}"
                time.sleep(1.5 * (attempt + 1))
        else:
            return {"key": key, "url": url, "ok": False, "error": err, "sec": round(time.perf_counter() - t0, 2)}
    try:
        data = json.loads(raw)
    except ValueError as e:
        return {"key": key, "url": url, "ok": False, "error": f"JSON: {e}", "sec": round(time.perf_counter() - t0, 2)}
    return {"key": key, "url": url, "ok": True, "data": data, "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest(),
            "last_modified": lm, "sec": round(time.perf_counter() - t0, 2)}


def fetch_all(workers: int) -> tuple[dict, float]:
    t0 = time.perf_counter()
    if workers <= 1:
        res = [fetch(k, u) for k, u in SOURCES.items()]
    else:
        with ThreadPoolExecutor(max_workers=workers) as ex:
            res = list(ex.map(lambda kv: fetch(*kv), SOURCES.items()))
    return {r["key"]: r for r in res}, round(time.perf_counter() - t0, 2)


# ───────────────────────── 서비스별 측정 ─────────────────────────
def pct(n, d):
    return round(100 * n / d, 1) if d else None


def filled(v):
    return v not in (None, "", [], {}, 0)


def m_culture(f):
    d = f["culture"]["data"]
    n = len(d)
    cityhall = sum(1 for x in d if x.get("lat") and round(x["lat"], 3) == 37.567 and round(x["lng"], 3) == 126.978)
    genre = Counter(x.get("genre") for x in d)
    build = (f.get("culture_build") or {}).get("data") or {}
    return {
        "label": "컬처플로우 공연·전시·행사", "count": n, "ids": [str(x.get("id")) for x in d],
        "source_time": build.get("generatedAt"),
        "depth": {
            "줄거리(소개글) 있음 %": pct(sum(1 for x in d if len(x.get("synopsis") or "") >= 80), n),
            "출연진 있음 %": pct(sum(1 for x in d if filled(x.get("cast"))), n),
            "소개 이미지 있음 %": pct(sum(1 for x in d if filled(x.get("synopsisImages"))), n),
            "좌표 없음": sum(1 for x in d if not x.get("lat")),
            "시청 기본좌표에 찍힘": cityhall,
            "장소 미상(장소 확인 필요)": sum(1 for x in d if (x.get("venue") or "") == "장소 확인 필요"),
        },
        "breakdown": dict(genre.most_common(12)),
    }


def m_calendar(f):
    d = f["calendar"]["data"]
    items = d.get("items", [])
    return {"label": "렛츠캘린더 문화 일정(컬처플로우 투영)", "count": len(items), "ids": [str(x.get("id")) for x in items],
            "source_time": d.get("generatedAt"),
            "depth": {"컬처플로우 대비 %": pct(len(items), len(f["culture"]["data"])) if f["culture"]["ok"] else None}}


def m_camp(f):
    d = f["camp"]["data"]
    cat = (f.get("camp_catalog") or {}).get("data") or {}
    n = len(d)
    return {"label": "렛츠캠핑 캠핑장", "count": n, "ids": [str(x.get("id")) for x in d],
            "source_time": cat.get("generated_at"),
            "depth": {"좌표 있음 %": pct(sum(1 for x in d if x.get("lat")), n),
                      "부대시설 있음 %": pct(sum(1 for x in d if filled(x.get("amenities"))), n),
                      "현장 조건 조사 %": pct(sum(1 for x in d if (x.get("field_conditions") or {}).get("status") == "SURVEYED"), n)}}


def m_cctv(f):
    d = f["cctv"]["data"]
    rows = d.get("rows", [])
    src = Counter((r[0].split("_")[0] if r and isinstance(r[0], str) else "?") for r in rows)
    return {"label": "렛츠뷰 CCTV", "count": len(rows), "ids": [str(r[0]) for r in rows], "source_time": d.get("gen"),
            "breakdown": dict(src.most_common(10))}


def m_people(f):
    d = f["people"]["data"]
    c = d.get("counts", {})
    idx = (f.get("people_index") or {}).get("data") or {}
    return {"label": "렛츠피플 인물", "count": c.get("profiles"), "source_time": d.get("observed_at"),
            "ids": [x.get("u", "") for x in idx.get("items", [])],
            "depth": {"사진 있음 %": pct(c.get("with_photo", 0), c.get("profiles")), "작품 연결": c.get("works"),
                      "기관 확인 사실": c.get("institutional_facts"), "검색 색인 인물": idx.get("count")}}


def m_insu(f):
    d = f["insu"]["data"]
    c = d.get("counts", {})
    return {"label": "렛츠인슈 보험상품", "count": c.get("products"), "source_time": d.get("updated_at"),
            "depth": {"분류된 상품 %": pct(c.get("categorized", 0), c.get("products")), "약관 문서": c.get("documents"),
                      "본문 색인 문서 %": pct(c.get("indexed_docs", 0), c.get("documents")), "판매 버전": c.get("versions"),
                      "보험사": c.get("insurers")}}


def m_law(f):
    d = f["law"]["data"]
    t = d.get("totals", {})
    a = (f.get("law_analysis") or {}).get("data") or {}
    return {"label": "렛츠로 판례·결정례", "count": d.get("sum_lawgo"), "source_time": d.get("generated_at"),
            "depth": {"판례": t.get("prec"), "분석된 판례 %": pct(a.get("analysed", 0), a.get("total_precedents")),
                      "주문·선고 추출 판례": a.get("with_sentence"), "심급 연결 사슬": a.get("chains")},
            "breakdown": t}


def m_art(f):
    d = f["art"]["data"]
    arts = d.get("artists", [])
    works = sum(m.get("count", 0) for m in d.get("museums", []))
    lm = f["art"].get("last_modified")
    return {"label": "렛츠아트 작품", "count": works, "ids": [a.get("id") for a in arts], "id_kind": "작가",
            "source_time": lm,
            "depth": {"작가": len(arts), "생몰년 있음 %": pct(sum(1 for a in arts if a.get("life")), len(arts)),
                      "미술관": len(d.get("museums", [])), "주제": len(d.get("themes", []))}}


def m_asset(f):
    s = f["asset_market"]["data"]
    dd = (f.get("asset_dart") or {}).get("data") or {}
    items = dd.get("items", [])
    return {"label": "렛츠에셋 시세·공시", "count": s.get("count"), "source_time": s.get("updated_at"),
            "ids": [str(x.get("rcept_no")) for x in items], "id_kind": "공시",
            "depth": {"공시(최근 창)": len(items), "공시 최신일": max((x.get("date") or "" for x in items), default=None)}}


def m_cart(f):
    d = f["cart_deals"]["data"]
    items = d.get("deals") or d.get("items") or []
    cat = (f.get("cart_catalog") or {}).get("data") or {}
    st = cat.get("stats", {})
    srcs = d.get("sources", {})
    return {"label": "렛츠카트 핫딜·상품", "count": len(items), "source_time": d.get("generatedAt"),
            "ids": [str(x.get("id") or x.get("url")) for x in items],
            "depth": {"규격 상품": st.get("products"), "규격표 있음 %": pct(st.get("withSpec", 0), st.get("products")),
                      "정상 수집 출처": sum(1 for v in srcs.values() if str(v.get("status")) in ("ok", "200")), "출처": len(srcs)}}


def m_meat(f):
    d = f["meat"]["data"]
    s = d.get("summary", {})
    return {"label": "렛츠미트 가격 기록", "count": s.get("total_history_rows"), "source_time": d.get("generated_at"),
            "depth": {"추적 상품": s.get("unique_products_analyzed"), "KAMIS 기준가 연결": s.get("kamis_matched_products")}}


def m_music(f):
    # 공용 검색 색인(상한·갱신 지연) 대신 본서비스 재생 카탈로그의 실제 곡 수를 센다.
    d = f["music"]["data"]
    meta = d.get("meta") or {}
    tracks = d.get("tracks") or []
    return {"label": "렛츠뮤직 곡", "count": meta.get("total") or len(tracks), "source_time": meta.get("updated"),
            "ids": ["player.html?id=" + str(t.get("id")) for t in tracks if t.get("id")]}


def m_metro(f):
    d = f["metro"]["data"]
    return {"label": "렛츠메트로 역(정적 기준 자료)", "count": len(d), "ids": [x.get("id") for x in d], "static": True}


def m_news(f):
    home = (f.get("news_home") or {}).get("data") or {}
    tree = (f.get("news_tree") or {}).get("data") or {}
    per_day = Counter()
    for x in tree.get("tree", []):
        p = x.get("path", "")
        if p.startswith("db/articles/") and x.get("type") == "blob":
            per_day[p.split("/")[2]] += 1
    today = datetime.now(KST).date()
    last14 = [(today - timedelta(days=i)).isoformat() for i in range(1, 15)]
    return {"label": "렛츠뉴스 기사 묶음(30분 단위 수집)", "count": sum(per_day.values()), "source_time": home.get("built_at"),
            "ids": sorted(per_day.keys()), "id_kind": "수집일",
            "depth": {"최근 14일 중 수집 없는 날": sum(1 for d in last14 if not per_day.get(d)),
                      "최근 14일 하루 평균 묶음": round(sum(per_day.get(d, 0) for d in last14) / 14, 1),
                      "하루 기대 묶음": 48},
            "breakdown": {d: per_day.get(d, 0) for d in sorted(last14)}}


MEASURES = {"culture": m_culture, "calendar": m_calendar, "camp": m_camp, "cctv": m_cctv, "people": m_people, "insu": m_insu,
            "law": m_law, "art": m_art, "asset": m_asset, "cart": m_cart, "meat": m_meat, "music": m_music, "metro": m_metro,
            "news": m_news}
PRIMARY = {"culture": "culture", "calendar": "calendar", "camp": "camp", "cctv": "cctv", "people": "people", "insu": "insu",
           "law": "law", "art": "art", "asset": "asset_market", "cart": "cart_deals", "meat": "meat", "music": "music",
           "metro": "metro", "news": "news_tree"}


# ───────────────────────── 교차 연결(온톨로지 씨앗) ─────────────────────────
def hav(a, b, c, d):
    r = math.radians
    x = math.sin(r(c - a) / 2) ** 2 + math.cos(r(a)) * math.cos(r(c)) * math.sin(r(d - b) / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))


def grid(points, cell):
    g = defaultdict(list)
    for p in points:
        g[(int(p[0] / cell), int(p[1] / cell))].append(p)
    return g


def near_count(src, dst, km):
    """src 중 dst 지점이 km 안에 하나라도 있는 비율과 가장 가까운 거리 목록."""
    cell = km / 111.0 * 1.5
    g = grid(dst, cell)
    hit = 0
    for p in src:
        cx, cy = int(p[0] / cell), int(p[1] / cell)
        if any(hav(p[0], p[1], q[0], q[1]) <= km for dx in (-1, 0, 1) for dy in (-1, 0, 1) for q in g.get((cx + dx, cy + dy), ())):
            hit += 1
    return hit


def name_hits(names, texts, minlen=3):
    """이름 사전(names)이 문장(texts)에 몇 건 등장하는지. 정확 부분일치(공백 무시)."""
    names = sorted({n for n in names if n and len(n) >= minlen}, key=len, reverse=True)
    if not names:
        return 0, Counter()
    pat = re.compile("|".join(re.escape(n) for n in names))
    c = Counter()
    hit = 0
    for t in texts:
        found = set(pat.findall(t or ""))
        if found:
            hit += 1
            c.update(found)
    return hit, c


def cross_links(f) -> dict:
    out = {}
    ok = lambda k: f.get(k, {}).get("ok")  # noqa: E731
    if ok("culture") and ok("art"):
        ex = [x for x in f["culture"]["data"] if x.get("genre") in ("exhibition", "museum")]
        # 생몰년이 있는 사람만(작가 목록에 기관·교과서 같은 이름이 섞여 있어 걸러 낸다)
        names = [a["name"] for a in f["art"]["data"]["artists"] if a.get("name") and a.get("life") and not re.search(r"[A-Za-z]", a["name"])]
        hit, c = name_hits(names, [f"{x.get('title','')} {x.get('description','')}" for x in ex])
        out["culture_exhibition↔art_artist"] = {"설명": "컬처플로우 전시 중 렛츠아트 작가 이름이 나오는 전시", "대상": len(ex), "연결": hit,
                                               "상위": c.most_common(8), "현재 화면 연결": False}
    if ok("culture") and ok("music_curation"):
        tr = f["music_curation"]["data"].get("tracks", {}).values()
        surnames = set()
        for t in tr:
            n = (t.get("composerKo") or "").split()
            if n:
                surnames.add(n[-1])
        marker = re.compile(r"클래식|협주곡|소나타|교향곡|피아노|리사이틀|오케스트라|필하모닉|실내악|독주회|첼로|바이올린|오페라")
        cl = [x for x in f["culture"]["data"] if x.get("genre") in ("classic_tradition", "concert")]
        texts = [t for t in (f"{x.get('title','')} {x.get('description','')}" for x in cl) if marker.search(t)]
        hit, c = name_hits(surnames, texts, minlen=2)
        out["culture_classic↔music_composer"] = {"설명": "클래식 공연 중 렛츠뮤직 큐레이션 작곡가(성)가 나오는 공연", "대상": len(cl), "연결": hit,
                                                "상위": c.most_common(8), "현재 화면 연결": False}
    if ok("culture") and ok("people_index"):
        items = f["people_index"]["data"].get("items", [])
        dup = Counter(x.get("t") for x in items)
        perf = re.compile(r"배우|가수|성악|소프라노|테너|바리톤|피아니스트|바이올리니스트|첼리스트|지휘자|연주|뮤지컬|무용|국악|소리꾼|작곡가|코미디언|개그맨|방송인")
        # 동명이인을 피하려고 색인에 한 번만 나오고, 설명에 공연 관련 직업이 있는 인물만 쓴다
        names = [x["t"] for x in items if x.get("t") and dup[x["t"]] == 1 and perf.search(x.get("d") or "")]
        withcast = [x for x in f["culture"]["data"] if filled(x.get("cast"))]
        texts = [x["cast"] if isinstance(x["cast"], str) else " ".join(map(str, x["cast"])) for x in withcast]
        hit, c = name_hits([n for n in names if len(n) >= 3], texts)
        out["culture_cast↔people"] = {"설명": "출연진 정보가 있는 공연 중 렛츠피플 공연 관련 인물(동명이인 없음)이 출연하는 공연", "대상": len(withcast), "연결": hit,
                                      "상위": c.most_common(8), "현재 화면 연결": False}
    if ok("news_home") and ok("people_index"):
        names = {x.get("t") for x in f["people_index"]["data"].get("items", []) if x.get("t") and len(x["t"]) >= 2}
        subs = []
        for s in f["news_home"]["data"].get("storylines", []):
            if s.get("subject_type") != "person":
                continue
            subj = s.get("subject")
            subj = subj.get("name") if isinstance(subj, dict) else subj
            if subj:
                subs.append(str(subj))
        hit = sum(1 for s in set(subs) if s in names)
        subs = list(set(subs))
        out["news_storyline↔people"] = {"설명": "렛츠뉴스 첫 화면 이야기의 인물 주인공 중 렛츠피플 검색 색인(상위 1만2천 명)에 있는 인물", "대상": len(subs), "연결": hit,
                                        "현재 화면 연결": True}
    if ok("camp") and ok("cctv"):
        camps = [(x["lat"], x["lng"]) for x in f["camp"]["data"] if x.get("lat") and x.get("lng")]
        cams = [(r[2], r[3]) for r in f["cctv"]["data"].get("rows", []) if isinstance(r[2], (int, float)) and r[2]]
        hit = near_count(camps, cams, 5.0)
        out["camp↔cctv(5km)"] = {"설명": "반경 5km 안에 렛츠뷰 CCTV가 있는 캠핑장(가는 길·현지 날씨 확인)", "대상": len(camps), "연결": hit,
                                 "현재 화면 연결": False}
    if ok("culture") and ok("metro"):
        ven = {}
        for x in f["culture"]["data"]:
            if x.get("lat") and x.get("region") in ("seoul", "gyeonggi", "incheon") and not (round(x["lat"], 3) == 37.567 and round(x["lng"], 3) == 126.978):
                ven[x.get("venueCanonicalId") or x.get("venue")] = (x["lat"], x["lng"])
        st = [(s["lat"], s["lng"]) for s in f["metro"]["data"] if s.get("lat")]
        hit = near_count(list(ven.values()), st, 0.8)
        out["culture_venue↔metro(800m)"] = {"설명": "수도권 공연장·전시장 중 800m 안에 지하철역이 있는 곳(가는 길 안내)", "대상": len(ven), "연결": hit,
                                            "현재 화면 연결": False}
    if ok("insu") and ok("asset_dart"):
        ins = [i.get("name") for i in f["insu"]["data"].get("insurers", []) if i.get("name")]
        items = f["asset_dart"]["data"].get("items", [])
        base = {re.sub(r"(주식회사|\(주\)|보험|생명|화재|손해|해상)", "", n).strip() for n in ins}
        insco = [x.get("corp", "") for x in items if re.search(r"생명|화재|손해|해상|보험", x.get("corp", ""))]
        hit, c = name_hits([b for b in base if len(b) >= 2], insco, minlen=2)
        out["insu_insurer↔asset_dart"] = {"설명": "렛츠에셋 최근 공시 중 렛츠인슈 보험사의 공시(보험사 이름이 들어간 회사)", "대상": len(items), "연결": hit,
                                          "상위": c.most_common(8), "현재 화면 연결": False}
    return out


# ───────────────────────── 원장 기록 ─────────────────────────
def classify(prev: dict | None, cur: dict, added: int | None, removed: int | None, src_age_h: float | None, static: bool) -> str:
    if static:
        return "정적 자료"
    if src_age_h is not None and src_age_h > 48:
        return "갱신 멈춤"
    if prev is None:
        return "첫 관측"
    if prev.get("sha256") == cur.get("sha256"):
        return "변화 없음"
    if added is not None:
        if added and removed and removed >= added * 0.8:
            return "교체형(새 항목만큼 사라짐)"
        if added and (not removed or removed < added * 0.8):
            return "누적 중"
        if removed and not added:
            return "감소"
    d = (cur.get("count") or 0) - (prev.get("count") or 0)
    return "누적 중" if d > 0 else ("감소" if d < 0 else "같은 건수·내용 변경")


def age_hours(ts: str | None, now: datetime) -> float | None:
    if not ts:
        return None
    try:
        if re.match(r"^[A-Z][a-z]{2}, ", ts):
            from email.utils import parsedate_to_datetime
            t = parsedate_to_datetime(ts)
        elif re.match(r"^\d{4}-\d{2}-\d{2}$", ts):
            t = datetime.fromisoformat(ts).replace(tzinfo=KST)
        else:
            t = datetime.fromisoformat(ts.replace("Z", "+00:00"))
            if t.tzinfo is None:
                t = t.replace(tzinfo=KST if "+" not in ts else timezone.utc)
        return round((now - t).total_seconds() / 3600, 1)
    except Exception:  # noqa: BLE001
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/data_ledger")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--benchmark", action="store_true", help="순차·병렬 내려받기 시간을 함께 잰다")
    a = ap.parse_args()
    out = Path(a.out)
    (out / "ids").mkdir(parents=True, exist_ok=True)
    now = datetime.now(KST)
    bench = {}
    if a.benchmark:
        _, bench["sequential_sec"] = fetch_all(1)
    files, sec = fetch_all(a.workers)
    bench[f"parallel_{a.workers}_sec"] = sec
    t1 = time.perf_counter()
    prev_latest = {}
    lp = out / "latest.json"
    if lp.exists():
        prev_latest = {s["service"]: s for s in json.loads(lp.read_text(encoding="utf-8")).get("services", [])}
    services = []
    for svc, fn in MEASURES.items():
        pk = PRIMARY[svc]
        src = files.get(pk, {})
        row = {"service": svc, "url": src.get("url"), "fetched": bool(src.get("ok"))}
        if not src.get("ok"):
            row.update({"status": "읽기 실패", "error": src.get("error")})
            services.append(row)
            continue
        try:
            m = fn(files)
        except Exception as e:  # noqa: BLE001
            row.update({"status": "측정 실패", "error": f"{type(e).__name__}: {e}"[:200]})
            services.append(row)
            continue
        ids = m.pop("ids", None)
        row.update({k: v for k, v in m.items() if k != "static"})
        row.update({"bytes": src.get("bytes"), "sha256": src.get("sha256"), "last_modified": src.get("last_modified")})
        added = removed = None
        idp = out / "ids" / f"{svc}.txt.gz"
        if ids is not None:
            cur = {str(i) for i in ids if i}
            row["distinct_ids"] = len(cur)
            if idp.exists():
                old = set(gzip.decompress(idp.read_bytes()).decode("utf-8").split("\n")) - {""}
                added, removed = len(cur - old), len(old - cur)
                row["added_since_prev"], row["removed_since_prev"] = added, removed
            idp.write_bytes(gzip.compress("\n".join(sorted(cur)).encode("utf-8"), mtime=0))
        prev = prev_latest.get(svc)
        if prev and prev.get("count") is not None and row.get("count") is not None:
            row["count_delta"] = row["count"] - prev["count"]
        row["source_age_h"] = age_hours(row.get("source_time") or src.get("last_modified"), now)
        row["status"] = classify(prev, row, added, removed, row["source_age_h"], bool(m.get("static")))
        services.append(row)
    links = cross_links(files)
    bench["analysis_sec"] = round(time.perf_counter() - t1, 2)
    bench["downloaded_mb"] = round(sum(f.get("bytes", 0) for f in files.values()) / 1e6, 1)
    doc = {"schema": "lets.data_ledger.v1", "generated_at": now.isoformat(timespec="seconds"),
           "rule": "읽은 정본 파일에서 센 값만 기록합니다. 목표치·워크플로 성공을 수집 건수로 바꾸지 않습니다.",
           "benchmark": bench, "services": services, "cross_links": links}
    lp.write_text(json.dumps(doc, ensure_ascii=False, indent=1), encoding="utf-8")
    with (out / "history.jsonl").open("a", encoding="utf-8") as h:
        h.write(json.dumps({"at": doc["generated_at"], "services": {s["service"]: {k: s.get(k) for k in (
            "status", "count", "count_delta", "added_since_prev", "removed_since_prev", "source_age_h", "sha256", "depth")} for s in services},
            "links": {k: v.get("연결") for k, v in links.items()}}, ensure_ascii=False) + "\n")
    print(json.dumps({"benchmark": bench, "status": {s["service"]: s.get("status") for s in services}}, ensure_ascii=False))


if __name__ == "__main__":
    sys.exit(main())
