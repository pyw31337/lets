"""법령 어댑터를 가짜 API 응답으로 시험: 목록 → 본문 작업 생성 → 본문 → 텍스트 저장·색인."""
import os, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..")); sys.path.insert(0, os.path.dirname(__file__))
from test_queue import FakeD1
from ingest.queue import Queue
from ingest.r2 import LocalStore
from ingest.adapters import law
import ingest.adapters.law as L

calls = []
def fake_get(params, ctx):
    calls.append(dict(params))
    if params["_ep"] == "lawSearch":
        return {"PrecSearch": {"totalCnt": "250", "prec": [{"판례일련번호": str(100 + params["page"] * 10 + i), "사건명": "임대차 보증금", "법원명": "대법원", "선고일자": "20250101"} for i in range(2)]}}
    return {"PrecService": {"판시사항": "대항력 발생 시기", "판결요지": "<p>전입신고 다음 날 0시</p>", "판례내용": "【이유】 상고를 기각한다. " * 3, "사건번호": "2023다1"}}
L._get = fake_get
os.environ["LAW_OC"] = "x"
d1 = FakeD1(); q = Queue(d1, "w1"); tmp = tempfile.mkdtemp(); store = LocalStore(tmp)
class Ctx:
    def __init__(s): s.queue, s.store, s.vault = q, store, tmp
    def throttle(s): pass
ctx = Ctx()
law.seed(q, ["prec"])
j = q.claim(law.SERVICE, law.KINDS, 5)[0]; assert j["kind"] == "prec_list"
r = law.handle(j, ctx)
kinds = {x["kind"]: x["n"] for x in d1.query("SELECT kind,count(*) n FROM jobs GROUP BY kind")}
assert kinds == {"prec_list": 3}, kinds                      # 250건 → 3쪽, 본문 작업은 따로 만들지 않는다
assert r["text_chars"] > 30 and os.path.exists(os.path.join(tmp, r["text_key"]))
import gzip, json
bundle = json.loads(gzip.decompress(open(os.path.join(tmp, r["text_key"]), "rb").read()))
assert len(bundle["docs"]) == 2 and bundle["docs"][0]["title"] == "임대차 보증금", bundle
assert d1.query("SELECT count(*) n FROM docs")[0]["n"] == 0   # 건별 D1 쓰기 없음
print("OK law adapter", kinds)
