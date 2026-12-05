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

    def claim(self, service, kinds, n=10):
        now = int(time.time())
        ph = ",".join("?" * len(kinds))
        rows = self.d1.query(
            f"UPDATE jobs SET status='leased', lease_owner=?, lease_until=?, attempts=attempts+1, updated_at=? WHERE job_id IN ("
            f"SELECT job_id FROM jobs WHERE service=? AND kind IN ({ph}) AND attempts<? AND (status='pending' OR (status='leased' AND lease_until<?)) "
            f"ORDER BY priority DESC, job_id LIMIT ?) RETURNING job_id,kind,key,payload,attempts",
            [self.worker, now + LEASE_SEC, now, service, *kinds, MAX_ATTEMPTS, now, n])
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
        w, p = ("WHERE service=?", (service,)) if service else ("", ())
        return self.d1.query(f"SELECT service,kind,status,count(*) n, coalesce(sum(text_chars),0) chars FROM jobs {w} GROUP BY service,kind,status ORDER BY service,kind,status", p)
