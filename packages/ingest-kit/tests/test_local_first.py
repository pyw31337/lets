"""로컬 우선 동작 시험: (1) 여러 프로세스가 같은 로컬 큐를 겹침 없이 나눠 처리 (2) 외부 서비스가 막혀도 수집 계속
(3) 동기화는 R2 → D1 순서, 예산 안에서만, 실패하면 이어서."""
import multiprocessing as mp, os, sqlite3, sys, tempfile, time, gzip, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingest.localdb import LocalDB
from ingest.queue import Queue
from ingest.r2 import LocalStore
from ingest import sync

def worker(path, name, out):
    q = Queue(LocalDB(path), name); got = []
    while True:
        jobs = q.claim("law", None, 7)
        if not jobs: break
        for j in jobs:
            got.append(j["job_id"]); q.done(j["job_id"], text_key=f"x/{j['job_id']}.json.gz", text_chars=3)
    out.put(got)

class FakeD1:
    """실제 D1 처럼 스키마를 가진 원격 DB 흉내. fail=True 면 한도 초과 오류."""
    def __init__(self):
        self.c = sqlite3.connect(":memory:"); self.c.row_factory = sqlite3.Row
        self.c.executescript(open(os.path.join(os.path.dirname(__file__), "schema.sql")).read()); self.fail = False; self.writes = 0
    def query(self, sql, params=()):
        if self.fail: raise RuntimeError("D1 HTTP 400: exceeded D1's free tier daily row read limit 7500")
        if sql.startswith(("INSERT", "UPDATE")): self.writes += 1
        cur = self.c.execute(sql, list(params)); rows = [dict(r) for r in cur.fetchall()] if cur.description else []
        self.c.commit(); return rows

class FakeR2:
    bucket = "t"
    def __init__(self): self.keys = {}; self.s3 = self
    def exists(self, k): return k in self.keys
    def put_object(self, Bucket, Key, Body, **kw): self.keys[Key] = Body

if __name__ == "__main__":
    tmp = tempfile.mkdtemp(); path = os.path.join(tmp, "q.sqlite")
    with sqlite3.connect(path) as legacy:
        with open(os.path.join(os.path.dirname(__file__), "schema.sql")) as schema:
            legacy.executescript(schema.read())
    db = LocalDB(path); q = Queue(db, "seed")
    for table in ("jobs", "docs"):
        assert db.query(f"SELECT 1 FROM pragma_table_info('{table}') WHERE name='d1_at'")
    q.enqueue_many([("law", "prec_list", f"p{i}", {"page": i}, 0) for i in range(300)])
    q.enqueue_many([("law", "prec_list", f"p{i}", {"page": i}, 0) for i in range(300)])
    assert db.query("SELECT count(*) n FROM jobs")[0]["n"] == 300, "중복 시드 무시 실패"
    # (1) 4개 프로세스 동시 처리 — 겹침 없음
    out = mp.Queue(); ps = [mp.Process(target=worker, args=(path, f"w{i}", out)) for i in range(4)]
    [p.start() for p in ps]; res = [out.get() for _ in ps]; [p.join() for p in ps]
    allids = [i for r in res for i in r]
    assert len(allids) == 300 and len(set(allids)) == 300, f"겹침/누락 {len(allids)} {len(set(allids))}"
    assert db.query("SELECT count(*) n FROM jobs WHERE status='done'")[0]["n"] == 300
    # (2) 외부 서비스 없이 끝까지 수집됨 — D1 객체를 한 번도 만들지 않았다(위 과정에 외부 호출 없음)
    # (3) 동기화: R2 → D1, 예산·한도·이어올리기
    root = os.path.join(tmp, "text_out"); st = LocalStore(root)
    for i in range(1, 301):
        if i <= 250: st.put_json_gz(f"x/{i}.json.gz", {"i": i})   # 250개만 파일이 있다(나머지는 R2 에 못 올림)
    st.put_json_gz("unreferenced.json.gz", {"private": True})
    r2 = FakeR2(); n, f = sync.sync_r2(db, root, r2)
    assert (n, f) == (250, 0) and len(r2.keys) == 250
    n2, _ = sync.sync_r2(db, root, r2); assert n2 == 0, "이미 올린 파일을 다시 올림"
    d1 = FakeD1()
    d1.fail = True
    j, d = sync.sync_d1(db, d1, row_budget=1000, log=lambda *_: None)
    assert (j, d) == (0, 0), "한도 초과인데 진행됨"
    assert db.query("SELECT count(*) n FROM jobs WHERE status='done'")[0]["n"] == 300, "동기화 실패가 수집 데이터를 건드림"
    d1.fail = False
    assert sync.sync_d1(db, d1, row_budget=100, log=lambda *_: None) == (0, 0), "같은 날 한도 재요청"
    assert d1.writes == 0
    sync._today = lambda: "2026-12-07"
    j, d = sync.sync_d1(db, d1, row_budget=100, log=lambda *_: None)
    assert j == 100, f"예산 100행 초과/미달 {j}"
    j2, _ = sync.sync_d1(db, d1, row_budget=100, log=lambda *_: None)
    assert j2 == 0, "같은 날 예산을 다시 씀"
    db.query("DELETE FROM sync_state WHERE name LIKE 'd1_rows:%'")
    j3, _ = sync.sync_d1(db, d1, row_budget=10000, log=lambda *_: None)
    # 텍스트 파일이 R2 에 있는 150개 중 이미 올린 100건 제외 = 나머지. 파일 없는 50개(251~300)는 보류
    remote = d1.query("SELECT count(*) n FROM jobs")[0]["n"]
    assert remote == 250, f"R2 에 없는 결과를 가리키는 색인이 올라감 {remote}"
    # 이어올리기: 남은 파일을 올리면 나머지 50건이 따라 올라간다
    for i in range(251, 301): st.put_json_gz(f"x/{i}.json.gz", {"i": i})
    sync.sync_r2(db, root, r2); db.query("DELETE FROM sync_state WHERE name LIKE 'd1_rows:%'")
    sync.sync_d1(db, d1, row_budget=10000, log=lambda *_: None)
    assert d1.query("SELECT count(*) n FROM jobs")[0]["n"] == 300
    # 반복 전송과 오래된 재기록이 원격을 변경하지 않는지 확인한다.
    sample = d1.query(f"SELECT {','.join(sync.JOB_COLS)} FROM jobs LIMIT 1")[0]
    cols = tuple(sample)
    upsert = sync._upsert_sql("jobs", cols, ("service", "kind", "key"), 1)
    before = d1.c.total_changes
    d1.query(upsert, list(sample.values()))
    sample["updated_at"] -= 1
    d1.query(upsert, list(sample.values()))
    assert d1.c.total_changes == before
    # 백업
    dest = os.path.join(tmp, "bk", "q.sqlite"); assert sync.backup(db, dest, log=lambda *_: None)
    assert sqlite3.connect(dest).execute("SELECT count(*) FROM jobs").fetchone()[0] == 300
    # D1 → 로컬 가져오기: 로컬에서 이미 끝난 작업은 보존, 대기 중인 것만 원격 상태로 갱신
    d1b = FakeD1(); now = int(time.time())
    d1b.query("INSERT INTO jobs(service,kind,key,payload,status,created_at,updated_at,text_key) VALUES ('law','prec_list','pNEW','{}','done',?,?,'t.gz')", (now, now))
    d1b.query("INSERT INTO jobs(service,kind,key,payload,status,created_at,updated_at,text_key) VALUES ('law','prec_list','p0','{}','failed',?,?,NULL)", (now, now))
    Queue(db, "s").enqueue_many([("law", "prec_list", "pPEND", {}, 0)])
    d1b.query("INSERT INTO jobs(service,kind,key,payload,status,created_at,updated_at,text_key) VALUES ('law','prec_list','pPEND','{}','done',?,?,'u.gz')", (now, now))
    got = sync.import_d1(db, d1b, log=lambda *_: None)
    assert got >= 3
    st_ = {r["key"]: r["status"] for r in db.query("SELECT key,status FROM jobs WHERE key IN ('pNEW','p0','pPEND')")}
    assert st_ == {"pNEW": "done", "p0": "done", "pPEND": "done"}, st_   # p0 은 로컬 done 유지, pPEND 는 원격 done 반영
    # Failed or orphaned local objects never consume upload requests. A second call shares the daily budget.
    capped = LocalDB(os.path.join(tmp, "capped.sqlite"))
    queue = Queue(capped, "test")
    queue.enqueue("law", "prec_list", "p1")
    job = queue.claim("law", n=1)[0]
    queue.done(job["job_id"], text_key="x/1.json.gz")
    limited = FakeR2()
    assert sync.sync_r2(capped, root, limited, max_bytes=1) == (0, 0)
    assert sync.sync_r2(capped, root, limited, max_files=1) == (1, 0)
    queue.enqueue("law", "prec_list", "p2")
    job = queue.claim("law", n=1)[0]
    queue.done(job["job_id"], text_key="x/2.json.gz")
    assert sync.sync_r2(capped, root, limited, max_files=1) == (0, 0)
    assert limited.keys.keys() == {"x/1.json.gz"}
    regional = LocalDB(os.path.join(tmp, "service.sqlite"))
    d1b.query("INSERT INTO jobs(service,kind,key,payload,status,created_at,updated_at) VALUES ('insu','doc_url','other','{}','done',?,?)", (now, now))
    sync.import_d1(regional, d1b, service="law", text_root=root)
    assert regional.query("SELECT DISTINCT service FROM jobs") == [{"service": "law"}]
    assert regional.query("SELECT status,text_key FROM jobs WHERE key='pNEW'") == [{"status": "pending", "text_key": None}]
    print("OK local-first")
