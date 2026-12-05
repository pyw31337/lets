"""렛츠로 어댑터 — 국가법령정보센터 열린 API(DRF)로 현행·연혁 법령, 판례, 헌재, 해석례, 행정규칙, 자치법규를 전수 수집한다.
목록 작업(*_list)이 페이지를 훑으며 본문 작업(*_body)을 만들고, 본문 텍스트는 R2(letslaw-text)에 gz JSON 으로 저장한다.
환경변수: LAW_OC. ※ 응답 구조는 `ingest.py probe law` 로 먼저 확인할 것(이 어댑터는 방어적으로 파싱한다)."""
import json, os, re, time, urllib.parse, urllib.request

SERVICE = "law"
BASE = "https://www.law.go.kr/DRF"
# target: (목록 target, 목록 추가 파라미터, 식별자 필드, 본문 target, 본문 id 파라미터, 우선순위)
TARGETS = {
    "law":    ("eflaw", {"nw": "1,2,3"}, "법령일련번호", "law", "MST", 50),   # 시행일 법령(현행+연혁+시행예정) 전 버전
    "prec":   ("prec", {}, "판례일련번호", "prec", "ID", 40),
    "detc":   ("detc", {}, "헌재결정례일련번호", "detc", "ID", 30),
    "expc":   ("expc", {}, "법령해석례일련번호", "expc", "ID", 20),
    "admrul": ("admrul", {}, "행정규칙일련번호", "admrul", "ID", 10),
    "ordin":  ("ordin", {}, "자치법규일련번호", "ordin", "MST", 5),   # 본문은 ID 가 아니라 MST
}
KINDS = [f"{t}_list" for t in TARGETS] + [f"{t}_body" for t in TARGETS]
TEXT_KEYS = re.compile(r"(내용|제목|요지|사항|조문|이유|주문|결정|회답|질의|참조|전문|본문)")

def _get(params, ctx):
    ctx.throttle()
    url = f"{BASE}/{params.pop('_ep')}.do?" + urllib.parse.urlencode({"OC": os.environ["LAW_OC"], "type": "JSON", **params})
    req = urllib.request.Request(url, headers={"User-Agent": "LetsLaw-ingest/1.0", "Referer": "https://pyw31337.github.io/"})
    for a in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8", "ignore"))
        except Exception as e:
            if a == 3 or "404" in str(e): raise
            time.sleep(3 * (a + 1))

def _first_list(d):
    root = next((v for v in d.values() if isinstance(v, dict)), d)
    for k, v in root.items():
        if isinstance(v, list): return root, v
        if isinstance(v, dict): return root, [v]
    return root, []

def flatten(node, out):
    """본문 JSON 에서 사람이 읽는 글만 순서대로 모은다."""
    if isinstance(node, dict):
        for k, v in node.items():
            if isinstance(v, str) and v.strip() and TEXT_KEYS.search(k): out.append(re.sub(r"<[^>]+>", " ", v).strip())
            elif isinstance(v, (dict, list)): flatten(v, out)
    elif isinstance(node, list):
        for v in node: flatten(v, out)
    elif isinstance(node, str) and node.strip():
        out.append(re.sub(r"<[^>]+>", " ", node).strip())

def handle(job, ctx):
    kind, key, pl = job["kind"], job["key"], job["payload"]
    tname, step = kind.rsplit("_", 1)
    ltarget, extra, idf, btarget, idp, prio = TARGETS[tname]
    q = ctx.queue
    if step == "list":
        page = int(pl.get("page", 1))
        d = _get({"_ep": "lawSearch", "target": ltarget, "display": 100, "page": page, **extra}, ctx)
        root, items = _first_list(d)
        total = int(re.sub(r"\D", "", str(root.get("totalCnt", "0"))) or 0)
        rows = []
        for it in items:
            if not isinstance(it, dict) or not it.get(idf): continue
            rows.append((SERVICE, f"{tname}_body", str(it[idf]), {k: it[k] for k in list(it)[:12]}, prio))
        q.enqueue_many(rows)
        if page == 1 and total > 100:   # 첫 쪽을 처리하는 작업이 나머지 쪽 작업을 만든다
            q.enqueue_many([(SERVICE, f"{tname}_list", f"p{p}", {"page": p}, prio + 1) for p in range(2, (total + 99) // 100 + 1)])
        return {"text_chars": len(items), "method": f"list total={total}"}
    d = _get({"_ep": "lawService", "target": btarget, idp: key}, ctx)
    parts = []; flatten(d, parts)
    text = "\n".join(p for p in parts if p)
    if "일치하는" in text and len(text) < 80:
        # 국세·지방세법령정보시스템 출처 판례 등 API 에 본문이 없는 건: 오류 재시도 대신 건너뛴다(메타만 docs 기록)
        return {"text_chars": 0, "method": "no-body-skip"}
    if len(text) < 20: raise RuntimeError("본문 비어 있음(404)")
    doc = {"service": SERVICE, "type": tname, "id": key, "meta": pl, "text": text, "source": f"law.go.kr/DRF {btarget} {idp}={key}"}
    tk = f"{tname}/{key}.json.gz"
    ctx.store.put_json_gz(tk, doc)
    title = pl.get("법령명한글") or pl.get("사건명") or pl.get("안건명") or pl.get("행정규칙명") or pl.get("자치법규명") or ""
    q.d1.query("INSERT OR REPLACE INTO docs(service,doc_id,title,issuer,product,period_from,period_to,text_key,text_chars,sha256,meta,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
               (SERVICE, f"{tname}:{key}", title, pl.get("소관부처명") or pl.get("법원명") or "", tname, pl.get("시행일자") or pl.get("선고일자") or "", pl.get("공포일자") or "", tk, len(text), None, json.dumps(pl, ensure_ascii=False)[:2000], int(time.time())))
    return {"text_key": tk, "text_chars": len(text), "method": "drf-json"}

def seed(queue, targets=None):
    rows = [(SERVICE, f"{t}_list", "p1", {"page": 1}, TARGETS[t][5] + 1) for t in (targets or TARGETS)]
    queue.enqueue_many(rows)
    return len(rows)

def probe(log=print):
    """응답 구조 확인용 — 맥에서 한 번 실행해 결과를 확인한다."""
    class C:
        def throttle(self): time.sleep(0.4)
    for t, (lt, extra, idf, bt, idp, _) in TARGETS.items():
        try:
            d = _get({"_ep": "lawSearch", "target": lt, "display": 2, "page": 1, **extra}, C())
            root, items = _first_list(d)
            log(f"{t}: totalCnt={root.get('totalCnt')} list_keys={list(root)[:6]} id_field_present={bool(items and isinstance(items[0], dict) and items[0].get(idf))}")
            if items and isinstance(items[0], dict) and items[0].get(idf):
                b = _get({"_ep": "lawService", "target": bt, idp: items[0][idf]}, C()); parts = []; flatten(b, parts)
                log(f"   body text chars={sum(map(len, parts))} top_keys={list(b)[:4]}")
        except Exception as e:
            log(f"{t}: 실패 {type(e).__name__} {str(e)[:120]}")
