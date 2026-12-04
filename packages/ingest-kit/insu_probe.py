#!/usr/bin/env python3
"""보험 협회·보험사 공시 페이지가 불러오는 JSON/파일 주소를 모은다(Playwright 필요: pip3 install playwright && playwright install chromium).
python3 insu_probe.py https://pub.insure.or.kr/ — 결과를 그대로 붙여 주시면 어댑터를 거기에 맞춘다."""
import json, sys
from playwright.sync_api import sync_playwright
url = sys.argv[1]; seen = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    pg.on("response", lambda r: seen.append((r.request.method, r.status, r.headers.get("content-type", "")[:40], r.url[:200])) if any(k in (r.headers.get("content-type", "")) for k in ("json", "pdf", "xml")) or r.url.lower().endswith((".pdf", ".do", ".json")) else None)
    pg.goto(url, wait_until="networkidle", timeout=60000)
    links = pg.eval_on_selector_all("a[href]", "els => els.map(e => [e.innerText.trim().slice(0,40), e.href]).slice(0,80)")
    b.close()
print(json.dumps({"requests": seen[:60], "links": links}, ensure_ascii=False, indent=1))
