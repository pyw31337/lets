"""보험협회 공시실(생명보험협회 pub.insure.or.kr · 손해보험협회 kpub.knia.or.kr) 페이지 수집.
보험료·보장 비교표, 불완전판매·보험금 부지급률, 소송공시, 실손 인상률 등 공시 표를 쪽 단위로 JSON 묶음(R2)에 저장하고,
첨부 파일(pdf·hwp·xls 등) 링크는 약관 문서 파이프라인(doc_url)으로 넘긴다. 공개 공시 자료만 대상으로 한다."""
import hashlib, html, re, time, urllib.parse, urllib.request
from html.parser import HTMLParser

UA = {"User-Agent": "Mozilla/5.0 (LetsInsu-ingest; official public disclosures only)"}
SITES = {"https://kpub.knia.or.kr": ["/productDisc/guide/productInf.do"], "https://pub.insure.or.kr": ["/"]}
FILE_EXT = (".pdf", ".hwp", ".hwpx", ".xls", ".xlsx", ".csv", ".zip", ".docx")

class _P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables, self._t, self._row, self._cell, self.title, self._in_title = [], None, None, None, "", False
        self.heads, self._h, self.links = [], None, []
        self._skip = 0
    def handle_starttag(self, tag, a):
        a = dict(a)
        if tag in ("script", "style", "noscript"): self._skip += 1
        elif tag == "title": self._in_title = True
        elif tag in ("h1", "h2", "h3"): self._h = ""
        elif tag == "table": self._t = []
        elif tag == "tr" and self._t is not None: self._row = []
        elif tag in ("td", "th") and self._row is not None: self._cell = ""
        elif tag == "a" and a.get("href"): self.links.append(a["href"])
    def handle_endtag(self, tag):
        if tag in ("script", "style", "noscript"): self._skip = max(0, self._skip - 1)
        elif tag == "title": self._in_title = False
        elif tag in ("h1", "h2", "h3") and self._h is not None:
            h = re.sub(r"\s+", " ", self._h).strip()
            if h: self.heads.append(h[:80])
            self._h = None
        elif tag in ("td", "th") and self._cell is not None and self._row is not None:
            self._row.append(re.sub(r"\s+", " ", self._cell).strip()); self._cell = None
        elif tag == "tr" and self._row is not None and self._t is not None:
            if any(self._row): self._t.append(self._row)
            self._row = None
        elif tag == "table" and self._t is not None:
            if self._t: self.tables.append(self._t)
            self._t = None
    def handle_data(self, d):
        if self._skip: return
        if self._in_title: self.title += d
        if self._h is not None: self._h += d
        if self._cell is not None: self._cell += d

def parse(page_html):
    p = _P(); p.feed(page_html)
    return p

def menu_urls(fetch):
    """두 협회 사이트의 메뉴(.do) 주소를 모은다."""
    out = []
    for base, seeds in SITES.items():
        found = set()
        for s in seeds:
            t = fetch(base + s)
            found |= {m for m in re.findall(r'href="(/[^"#]+\.do[^"#]*)"', t) if "javascript" not in m}
        found |= {s for s in seeds if s != "/"}
        out += [base + u for u in sorted(found)]
    return out

def handle(job, ctx):
    """assoc_page: 페이지 한 쪽 → 표·제목·첨부 링크를 R2 에 저장."""
    key, pl = job["key"], job["payload"]
    ctx.throttle()
    with urllib.request.urlopen(urllib.request.Request(key, headers=UA), timeout=60) as r:
        raw = r.read(8_000_000); final = r.geturl()
    page = raw.decode("utf-8", "ignore")
    p = parse(page)
    links = {urllib.parse.urljoin(final, h) for h in p.links}
    files = sorted(u for u in links if urllib.parse.urlparse(u).path.lower().endswith(FILE_EXT))
    h = hashlib.sha1(key.encode()).hexdigest()[:12]
    site = "knia" if "knia" in key else "klia"
    tk = f"assoc/{site}/{h}.json.gz"
    doc = {"service": "insu", "kind": "assoc_page", "url": final, "title": re.sub(r"\s+", " ", p.title).strip(), "headings": p.heads[:12],
           "tables": p.tables, "files": files, "fetched_at": int(time.time()), "source": "협회 공시실(공개 공시)"}
    n = sum(len(c) for t in p.tables for r in t for c in r)
    ctx.store.put_json_gz(tk, doc)
    if files:
        ctx.queue.enqueue_many([("insu", "doc_url", u, {"insurer": "협회", "source_page": key, "product": doc["title"]}, 8) for u in files[:50]])
    return {"text_key": tk, "text_chars": n, "method": f"assoc tables={len(p.tables)} files={len(files)}"}
