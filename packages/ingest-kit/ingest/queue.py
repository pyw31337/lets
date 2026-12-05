"""D1 작업 큐 — 임대(lease) 방식. 여러 기기가 동시에 가져가도 겹치지 않고, 기기가 죽으면 임대가 만료되어 다른 기기가 이어받는다."""
import json, time

LEASE_SEC = 900
MAX_ATTEMPTS = 5

class Queue:
    def __init__(self, d1, worker_id):
        self.d1, self.worker = d1, worker_id

    def enqueue(self, service, kind, key, payload=None, priority=0):
        now = int(time.time())
        self.d1.query("INSERT OR IGNORE INTO jobs(service,kind,key,payload,priority,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
                      (service, kind, key, json.dumps(payload or {}, ensure_ascii=False), priority, now, now))

    def enqueue_many(self, rows, chunk=14):  # D1 은 쿼리당 바인딩 변수 100개 제한: 7개 x 14행 = 98
        """rows: (service, kind, key, payload, priority) 목록. D1 요청 수를 줄이려 한 번에 여러 행을 넣는다."""
        now = int(time.time())
        for i in range(0, len(rows), chunk):
            part = rows[i:i + chunk]
            sql = "INSERT OR IGNORE INTO jobs(service,kind,key,payload,priority,created_at,updated_at) VALUES " + ",".join(["(?,?,?,?,?,?,?)"] * len(part))
            params = []
            for s, k, key, pl, pr in part:
                params += [s, k, key, json.dumps(pl or {}, ensure_ascii=False), pr, now, now]
            self.d1.query(sql, params)

    INDEXES = [
        "CREATE INDEX IF NOT EXISTS jobs_pending ON jobs(service, status, priority DESC, job_id)",
        "CREATE INDEX IF NOT EXISTS jobs_lease ON jobs(service, status, lease_until)",
    ]

    def ensure_indexes(self):
        """없는 인덱스만 만든다. 프로그램이 시작될 때마다 CREATE INDEX IF NOT EXISTS 를 보내면 이미 있어도 D1 쓰기 행이 하루 15만 건씩 쓰인다(무료 한도 10만)."""
        have = {r["name"] for r in self.d1.query("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'jobs_%'")}
        for sql in self.INDEXES:
            name = sql.split("EXISTS", 1)[1].split()[0]
            if name not in have: self.d1.query(sql)

    def claim(self, service, kinds=None, n=10):
        """대기 작업을 n건 가져온다. 서비스별 인덱스로 필요한 행만 읽는다(D1 무료 한도는 하루 읽기 500만 행).
        kinds 는 호환용 인자이며 서비스 하나의 작업만 쓰므로 무시한다."""
        now = int(time.time())
        rows = self.d1.query(
            "UPDATE jobs SET status='leased', lease_owner=?, lease_until=?, attempts=attempts+1, updated_at=? WHERE job_id IN ("
            "SELECT job_id FROM jobs WHERE service=? AND status='pending' AND attempts<? ORDER BY priority DESC, job_id LIMIT ?) "
            "RETURNING job_id,kind,key,payload,attempts",
            [self.worker, now + LEASE_SEC, now, service, MAX_ATTEMPTS, n])
        if len(rows) < n:   # 모자라면 임대가 만료된 작업(죽은 워커 몫)을 이어받는다
            rows += self.d1.query(
                "UPDATE jobs SET status='leased', lease_owner=?, lease_until=?, attempts=attempts+1, updated_at=? WHERE job_id IN ("
                "SELECT job_id FROM jobs WHERE service=? AND status='leased' AND lease_until<? AND attempts<? ORDER BY lease_until LIMIT ?) "
                "RETURNING job_id,kind,key,payload,attempts",
                [self.worker, now + LEASE_SEC, now, service, now, MAX_ATTEMPTS, n - len(rows)])
        for r in rows:
            r["payload"] = json.loads(r["payload"] or "{}")
        return rows

    def done(self, job_id, **f):
        self.d1.query("UPDATE jobs SET status='done', lease_owner=NULL, sha256=?, text_key=?, text_chars=?, method=?, error=NULL, updated_at=? WHERE job_id=? AND lease_owner=?",
                      (f.get("sha256"), f.get("text_key"), f.get("text_chars"), f.get("method"), int(time.time()), job_id, self.worker))

    def fail(self, job_id, err, retry=True):
        status = "pending" if retry else "failed"
        self.d1.query("UPDATE jobs SET status=CASE WHEN attempts>=? THEN 'failed' ELSE ? END, lease_owner=NULL, error=?, updated_at=? WHERE job_id=? AND lease_owner=?",
                      (MAX_ATTEMPTS, status, str(err)[:300], int(time.time()), job_id, self.worker))

    def heartbeat(self, service, host, claimed, done, failed, note=""):
        self.d1.query("INSERT INTO workers(worker_id,host,service,last_seen,claimed,done,failed,note) VALUES (?,?,?,?,?,?,?,?) "
                      "ON CONFLICT(worker_id) DO UPDATE SET last_seen=excluded.last_seen,claimed=excluded.claimed,done=excluded.done,failed=excluded.failed,note=excluded.note",
                      (self.worker, host, service, int(time.time()), claimed, done, failed, note))

    def stats(self, service=None):
        w, p = ("WHERE service LIKE ?", (service + "%",)) if service else ("", ())
        return self.d1.query(f"SELECT service,kind,status,count(*) n, coalesce(sum(text_chars),0) chars FROM jobs {w} GROUP BY service,kind,status ORDER BY service,kind,status", p)
