"""로컬 SQLite 작업 큐 저장소 — 수집은 항상 이 파일만 읽고 쓴다(외부 서비스 한도와 무관).
D1 클라이언트(`d1.D1`)와 같은 `query(sql, params)` 인터페이스라서 Queue 를 그대로 쓴다.
여러 워커 프로세스가 같은 파일을 동시에 열어도 되도록 WAL + busy_timeout 을 쓰고,
UPDATE ... RETURNING 한 문장이 쓰기 잠금 안에서 원자적으로 실행되어 작업이 겹치지 않는다."""
import os, sqlite3, threading

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (job_id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, payload TEXT, status TEXT NOT NULL DEFAULT 'pending', priority INTEGER NOT NULL DEFAULT 0, lease_owner TEXT, lease_until INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, sha256 TEXT, text_key TEXT, text_chars INTEGER, method TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, d1_at INTEGER, UNIQUE(service, kind, key));
CREATE INDEX IF NOT EXISTS jobs_pending ON jobs(service, status, priority DESC, job_id);
CREATE INDEX IF NOT EXISTS jobs_lease ON jobs(service, status, lease_until);
CREATE INDEX IF NOT EXISTS jobs_unsynced ON jobs(updated_at) WHERE status IN ('done','failed');
CREATE TABLE IF NOT EXISTS workers (worker_id TEXT PRIMARY KEY, host TEXT, service TEXT, last_seen INTEGER, claimed INTEGER DEFAULT 0, done INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, note TEXT);
CREATE TABLE IF NOT EXISTS docs (service TEXT NOT NULL, doc_id TEXT NOT NULL, title TEXT, issuer TEXT, product TEXT, period_from TEXT, period_to TEXT, text_key TEXT, text_chars INTEGER, sha256 TEXT, meta TEXT, updated_at INTEGER, d1_at INTEGER, PRIMARY KEY(service, doc_id));
CREATE INDEX IF NOT EXISTS docs_sha ON docs(service, sha256);
CREATE TABLE IF NOT EXISTS sync_state (name TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS r2_synced (key TEXT PRIMARY KEY, synced_at INTEGER NOT NULL);
"""


class LocalDB:
    def __init__(self, path):
        self.path = path
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self._local = threading.local()
        self.query("PRAGMA journal_mode=WAL")
        for stmt in [s for s in SCHEMA.split(";\n") if s.strip()]:
            self.query(stmt)

        tables = ("jobs", "docs")
        if any(not self.query(f"SELECT 1 FROM pragma_table_info('{table}') WHERE name='d1_at'") for table in tables):
            conn = self._conn()
            conn.execute("BEGIN IMMEDIATE")
            try:
                for table in tables:
                    if not self.query(f"SELECT 1 FROM pragma_table_info('{table}') WHERE name='d1_at'"):
                        conn.execute(f"ALTER TABLE {table} ADD COLUMN d1_at INTEGER")
                conn.commit()
            except Exception:
                conn.rollback()
                raise

    def _conn(self):
        c = getattr(self._local, "c", None)
        if c is None:
            c = sqlite3.connect(self.path, timeout=60, isolation_level=None)  # 문장마다 자동 커밋
            c.row_factory = sqlite3.Row
            c.execute("PRAGMA busy_timeout=60000")
            c.execute("PRAGMA synchronous=NORMAL")
            self._local.c = c
        return c

    def query(self, sql, params=()):
        cur = self._conn().execute(sql, list(params))
        return [dict(r) for r in cur.fetchall()] if cur.description else []

    def get_state(self, name, default=None):
        r = self.query("SELECT value FROM sync_state WHERE name=?", (name,))
        return r[0]["value"] if r else default

    def set_state(self, name, value):
        self.query("INSERT INTO sync_state(name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", (name, str(value)))

    def backup_to(self, dest):
        """SQLite 백업 API 로 일관된 스냅샷을 외장하드 등 다른 경로에 남긴다."""
        os.makedirs(os.path.dirname(os.path.abspath(dest)), exist_ok=True)
        tmp = dest + ".tmp"
        dst = sqlite3.connect(tmp)
        try:
            self._conn().backup(dst)
        finally:
            dst.close()
        os.replace(tmp, dest)
