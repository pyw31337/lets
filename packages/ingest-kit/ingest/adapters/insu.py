"""렛츠인슈 어댑터 — 보험약관 문서(PDF·이미지)를 내려받아 텍스트를 뽑아 R2(letsinsu-text)에 올린다.
원본 파일은 올리지 않고 외장하드 볼트에 sha256 이름으로 둔다(재수집·재OCR 방지). 텍스트와 색인 행만 서비스에 올라간다.
작업 종류: html_list(공시 페이지에서 문서 링크 찾기 → doc_url 생성), doc_url(내려받기→텍스트)."""
import hashlib, json, os, re, time, urllib.parse, urllib.request

from .. import extract, net
from . import assoc

SERVICE = "insu"
KINDS = ["html_list", "doc_url", "assoc_page"]
UA = {"User-Agent": "Mozilla/5.0 (LetsInsu-ingest; official public disclosures only)"}
DOC_EXT = (".pdf", ".hwp", ".docx", ".png", ".jpg", ".jpeg")
MAX_BYTES = 120_000_000

def _fetch(url, ctx, limit=MAX_BYTES):
    ctx.throttle()
    with net.open_url(url, UA, timeout=90) as r:
        data = r.read(limit + 1)
        if len(data) > limit: raise RuntimeError("파일이 너무 큼")
        return data, r.headers.get("Content-Type", ""), r.geturl()

def _ext(url, ctype):
    e = os.path.splitext(urllib.parse.urlparse(url).path)[1].lower()
    if e in DOC_EXT: return e
    if "pdf" in ctype: return ".pdf"
    return e or ".bin"

def _page(job, data, final, ctx):
    """문서 주소가 실제로는 HTML 페이지였던 경우: 표·제목을 텍스트 묶음으로 저장하고 첨부(pdf·hwp 등) 링크를 doc_url 로 넘긴다."""
    pl = job["payload"]
    p = assoc.parse(data.decode("utf-8", "ignore"))
    links = {urllib.parse.urljoin(final, h) for h in p.links if not h.lower().startswith(("javascript:", "mailto:", "tel:", "#"))}
    files = sorted(u for u in links if urllib.parse.urlparse(u).path.lower().endswith(assoc.FILE_EXT))
    n = sum(len(c) for t in p.tables for r in t for c in r)
    if not files and n < 30:
        raise RuntimeError("공시 페이지에 표·첨부 없음(스크립트로 그려지는 화면일 수 있음)")
    h = hashlib.sha1(job["key"].encode()).hexdigest()[:12]
    tk = f"insu_page/{h}.json.gz"
    ctx.store.put_json_gz(tk, {"service": SERVICE, "kind": "insurer_page", "url": final, "insurer": pl.get("insurer", ""), "title": re.sub(r"\s+", " ", p.title).strip(),
                               "headings": p.heads[:12], "tables": p.tables, "files": files, "fetched_at": int(time.time())})
    if files:
        ctx.queue.enqueue_many([(SERVICE, "doc_url", u, {"insurer": pl.get("insurer", ""), "source_page": job["key"]}, 10) for u in files[:50]])
    return {"text_key": tk, "text_chars": n, "method": f"page tables={len(p.tables)} files={len(files)}"}

def handle(job, ctx):
    kind, key, pl = job["kind"], job["key"], job["payload"]
    q = ctx.queue
    if kind == "assoc_page":
        return assoc.handle(job, ctx)
    if kind == "html_list":
        data, _, final = _fetch(key, ctx, 5_000_000)
        html = data.decode("utf-8", "ignore")
        links = {urllib.parse.urljoin(final, h) for h in re.findall(r'href=["\']([^"\']+)["\']', html) if not h.lower().startswith(("javascript:", "mailto:", "tel:", "#"))}
        docs = [u for u in links if urllib.parse.urlparse(u).path.lower().endswith(DOC_EXT)]
        q.enqueue_many([(SERVICE, "doc_url", u, {"insurer": pl.get("insurer", ""), "source_page": key}, 10) for u in docs])
        return {"text_chars": len(docs), "method": "html-links"}
    data, ctype, final = _fetch(key, ctx)
    if "html" in ctype.lower() and _ext(final, ctype) not in DOC_EXT:
        return _page(job, data, final, ctx)   # .do/.jsp/.shtm 처럼 문서가 아니라 공시 페이지인 경우
    sha = hashlib.sha256(data).hexdigest()
    dup = q.d1.query("SELECT text_key,text_chars FROM docs WHERE service='insu' AND sha256=? LIMIT 1", (sha,))
    ext = _ext(final, ctype)
    raw = os.path.join(ctx.vault, "raw", sha[:2], sha + ext)
    if not os.path.exists(raw):
        os.makedirs(os.path.dirname(raw), exist_ok=True); open(raw, "wb").write(data)
    if dup:   # 같은 파일(여러 판매기간이 같은 약관을 가리키는 경우)은 다시 추출하지 않는다
        tk, n, method = dup[0]["text_key"], dup[0]["text_chars"], "dedup"
    else:
        text, method = extract.extract(raw)
        if len(text) < 30: raise RuntimeError("텍스트 추출 결과 없음")
        tk = f"terms/{sha}.json.gz"
        ctx.store.put_json_gz(tk, {"service": SERVICE, "sha256": sha, "source_url": final, "meta": pl, "method": method, "text": text})
        n = len(text)
    q.d1.query("INSERT OR REPLACE INTO docs(service,doc_id,title,issuer,product,period_from,period_to,text_key,text_chars,sha256,meta,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
               (SERVICE, key, pl.get("title", ""), pl.get("insurer", ""), pl.get("product", ""), pl.get("period_from", ""), pl.get("period_to", ""), tk, n, sha, json.dumps(pl, ensure_ascii=False)[:2000], int(time.time())))
    return {"sha256": sha, "text_key": tk, "text_chars": n, "method": method}

def seed(queue, manifest_urls=(), doc_links=(), assoc_urls=(), platform_urls=()):
    rows = [(SERVICE, "assoc_page", u, {}, 30) for u in assoc_urls]
    rows += [(SERVICE, "assoc_page", u, {"depth": 0}, 25) for u in platform_urls]
    rows += [(SERVICE, "html_list", u, {"insurer": ins}, 20) for ins, u in manifest_urls]
    rows += [(SERVICE, "doc_url", u, {"insurer": ins}, 10) for ins, u in doc_links]
    queue.enqueue_many(rows)
    return len(rows)
