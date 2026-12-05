"""큐 동작 시험(SQLite 로 D1 흉내): 두 워커가 겹치지 않게 나눠 가져가고, 죽은 워커의 임대는 만료되어 이어받는지."""
import os, sqlite3, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingest.queue import Queue
import ingest.queue as qm

SCHEMA = open(os.path.join(os.path.dirname(__file__), "schema.sql")).read()

class FakeD1:
    def __init__(self):
        self.c = sqlite3.connect(":memory:"); self.c.row_factory = sqlite3.Row; self.c.executescript(SCHEMA)
    def query(self, sql, params=()):
        cur = self.c.execute(sql, list(params)); rows = [dict(r) for r in cur.fetchall()] if cur.description else []
        self.c.commit(); return rows

d1 = FakeD1()
a, b = Queue(d1, "mini"), Queue(d1, "imac")
a.enqueue_many([("law", "prec_body", str(i), {"i": i}, 0) for i in range(100)])
a.enqueue_many([("law", "prec_body", str(i), {"i": i}, 0) for i in range(100)])  # 중복 시드는 무시
assert d1.query("SELECT count(*) n FROM jobs")[0]["n"] == 100
ga, gb = a.claim("law", ["prec_body"], 30), b.claim("law", ["prec_body"], 30)
ids = {j["job_id"] for j in ga} | {j["job_id"] for j in gb}
assert len(ga) == 30 and len(gb) == 30 and len(ids) == 60, "두 워커가 겹쳐 가져감"
for j in ga[:10]: a.done(j["job_id"], text_key="x", text_chars=5)
# 아이맥이 죽었다고 가정 — 임대 만료 후 맥미니가 이어받는다
qm.LEASE_SEC = -1
d1.query("UPDATE jobs SET lease_until=0 WHERE lease_owner='imac'")
rest = a.claim("law", ["prec_body"], 200)
assert {j["job_id"] for j in gb} <= {j["job_id"] for j in rest}, "죽은 워커의 작업을 이어받지 못함"
# 실패 5회면 failed
j = rest[0]
d1.query("UPDATE jobs SET lease_owner='mini', status='leased', attempts=5 WHERE job_id=?", (j["job_id"],)); a.fail(j["job_id"], "x")
assert d1.query("SELECT status FROM jobs WHERE job_id=?", (j["job_id"],))[0]["status"] == "failed", "5회 실패 후 failed 아님"
# 인덱스 보장은 한 번만 만들고, 이미 있으면 CREATE 를 보내지 않는다
sent = []
orig = d1.query
d1.query = lambda sql, params=(): (sent.append(sql), orig(sql, params))[1]
a.ensure_indexes(); a.ensure_indexes()
creates = [x for x in sent if x.startswith("CREATE INDEX")]
assert len(creates) <= 2, "인덱스 생성문을 반복해서 보냄"
sent.clear(); a.ensure_indexes()
assert not [x for x in sent if x.startswith("CREATE")], "이미 있는 인덱스를 다시 만들려 함"
print("OK queue")
