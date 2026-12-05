CREATE TABLE jobs (job_id INTEGER PRIMARY KEY AUTOINCREMENT, service TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, payload TEXT, status TEXT NOT NULL DEFAULT 'pending', priority INTEGER NOT NULL DEFAULT 0, lease_owner TEXT, lease_until INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, sha256 TEXT, text_key TEXT, text_chars INTEGER, method TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(service, kind, key));
CREATE INDEX jobs_claim ON jobs(service, kind, status, lease_until, priority DESC);
CREATE TABLE workers (worker_id TEXT PRIMARY KEY, host TEXT, service TEXT, last_seen INTEGER, claimed INTEGER DEFAULT 0, done INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, note TEXT);
CREATE TABLE docs (service TEXT NOT NULL, doc_id TEXT NOT NULL, title TEXT, issuer TEXT, product TEXT, period_from TEXT, period_to TEXT, text_key TEXT, text_chars INTEGER, sha256 TEXT, meta TEXT, updated_at INTEGER, PRIMARY KEY(service, doc_id));
CREATE INDEX jobs_pending ON jobs(service, status, priority DESC, job_id);
CREATE INDEX jobs_lease ON jobs(service, status, lease_until);
