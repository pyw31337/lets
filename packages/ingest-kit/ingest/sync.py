"""로컬 → 외부 서비스 동기화. 수집이 한 단위(텍스트 묶음 파일, 완료된 작업)를 끝낸 뒤에만 R2·D1 로 올린다.
- 어느 쪽이든 실패·한도 초과가 나면 조용히 멈추고 다음 실행에서 이어 올린다. 수집은 영향을 받지 않는다.
- D1 쓰기는 하루 예산(행 수)을 정해 두고 그 안에서만 올린다. 무료 한도는 하루 쓰기 10만 행(인덱스 포함)이다.
- 순서: R2 텍스트 → D1 작업·문서 색인(텍스트가 올라간 것만). 색인이 가리키는 파일이 R2 에 없는 상태를 만들지 않는다."""
import json, os, time

JOB_COLS = ["service", "kind", "key", "payload", "status", "priority", "attempts", "sha256", "text_key", "text_chars", "method", "error", "created_at", "updated_at"]
DOC_COLS = ["service", "doc_id", "title", "issuer", "product", "period_from", "period_to", "text_key", "text_chars", "sha256", "meta", "updated_at"]
DEFAULT_D1_ROW_BUDGET = 15000     # 하루 D1 쓰기 예산(행). 인덱스 쓰기를 3배로 잡아도 무료 한도 10만 안
DEFAULT_D1_READ_BUDGET = 300000   # 하루 D1 읽기 예산(행). 무료 한도 500만


def _today():
    return time.strftime("%Y-%m-%d", time.gmtime())   # D1 한도는 UTC 자정에 초기화


def _quota_hit(e):
    s = str(e)
    return "7500" in s or "free tier" in s or "daily" in s.lower() and "limit" in s.lower()


def _budget_left(db, name, total):
    key = f"{name}:{_today()}"
    return total - int(db.get_state(key, 0)), key


def sync_r2(db, text_root, r2, log=print, max_files=2000):
    """text_out 아래 파일 중 아직 R2 에 올리지 않은 것을 올린다. 반환: (올림, 실패)."""
    if r2 is None or not os.path.isdir(text_root):
        return 0, 0
    done = fail = consec = 0
    for dirpath, _, names in os.walk(text_root):
        for n in sorted(names):
            if not n.endswith(".json.gz"): continue
            full = os.path.join(dirpath, n)
            key = os.path.relpath(full, text_root)
            if db.query("SELECT 1 FROM r2_synced WHERE key=?", (key,)): continue
            try:
                if not r2.exists(key):
                    body = open(full, "rb").read()
                    r2.s3.put_object(Bucket=r2.bucket, Key=key, Body=body, ContentType="application/json", ContentEncoding="gzip")
                db.query("INSERT OR REPLACE INTO r2_synced(key,synced_at) VALUES (?,?)", (key, int(time.time())))
                done += 1; consec = 0
            except Exception as e:
                fail += 1; consec += 1
                log(f"[sync r2] {key} 실패 {type(e).__name__}: {str(e)[:100]}")
                if consec >= 3: return done, fail   # 연속 실패 = 네트워크·권한 문제, 다음 실행으로 미룬다
            if done >= max_files: return done, fail
    return done, fail


def _upsert_sql(table, cols, conflict, n):
    ph = "(" + ",".join("?" * len(cols)) + ")"
    sets = ",".join(f"{c}=excluded.{c}" for c in cols if c not in conflict)
    return f"INSERT INTO {table}({','.join(cols)}) VALUES " + ",".join([ph] * n) + f" ON CONFLICT({','.join(conflict)}) DO UPDATE SET {sets}"


def _push(d1, table, cols, conflict, rows, per):
    for i in range(0, len(rows), per):
        part = rows[i:i + per]
        params = [v for r in part for v in r]
        d1.query(_upsert_sql(table, cols, conflict, len(part)), params)


def sync_d1(db, d1, row_budget=DEFAULT_D1_ROW_BUDGET, log=print, batch=700):
    """완료·실패한 작업과 문서 색인을 D1 로 올린다. 반환: 올린 행 수(작업, 문서)."""
    left, bkey = _budget_left(db, "d1_rows", row_budget)
    sent_jobs = sent_docs = 0
    try:
        while left > 0:
            rows = db.query(
                f"SELECT job_id,{','.join(JOB_COLS)} FROM jobs WHERE status IN ('done','failed') AND (d1_at IS NULL OR d1_at < updated_at) "
                "AND (text_key IS NULL OR text_key='' OR text_key IN (SELECT key FROM r2_synced)) ORDER BY updated_at, job_id LIMIT ?", (min(batch, left),))
            if not rows: break
            _push(d1, "jobs", JOB_COLS, ["service", "kind", "key"], [[r[c] for c in JOB_COLS] for r in rows], 7)
            now = int(time.time())   # 올린 시각을 행마다 남긴다 — 텍스트가 아직 R2 에 없어 건너뛴 행은 나중에 올라간다
            db.query(f"UPDATE jobs SET d1_at=? WHERE job_id IN ({','.join('?' * len(rows))}) AND updated_at<=?", [max(now, 0)] + [r["job_id"] for r in rows] + [now])
            left -= len(rows); sent_jobs += len(rows)
            db.set_state(bkey, int(db.get_state(bkey, 0)) + len(rows))
        while left > 0:
            rows = db.query(
                f"SELECT {','.join(DOC_COLS)} FROM docs WHERE (d1_at IS NULL OR d1_at < updated_at) AND text_key IN (SELECT key FROM r2_synced) "
                "ORDER BY updated_at LIMIT ?", (min(batch, left),))
            if not rows: break
            _push(d1, "docs", DOC_COLS, ["service", "doc_id"], [[r[c] for c in DOC_COLS] for r in rows], 8)
            now = int(time.time())
            for r in rows:
                db.query("UPDATE docs SET d1_at=? WHERE service=? AND doc_id=? AND updated_at<=?", (now, r["service"], r["doc_id"], now))
            left -= len(rows); sent_docs += len(rows)
            db.set_state(bkey, int(db.get_state(bkey, 0)) + len(rows))
    except Exception as e:
        if _quota_hit(e):
            log("[sync d1] D1 무료 한도 초과 — 수집은 계속하고 올리기는 다음 실행으로 미룹니다.")
        else:
            log(f"[sync d1] 중단 {type(e).__name__}: {str(e)[:160]}")
    return sent_jobs, sent_docs


def import_d1(db, d1, read_budget=DEFAULT_D1_READ_BUDGET, log=print, page=500):
    """D1 에 이미 쌓인 작업·문서를 로컬로 한 번 가져온다(이어받기 가능). 로컬에서 이미 진행한 작업은 덮지 않는다."""
    left, bkey = _budget_left(db, "d1_reads", read_budget)
    got = 0
    try:
        for table, pk in (("jobs", "job_id"), ("docs", "rowid")):
            while left > 0:
                cur = int(db.get_state(f"import_{table}_cursor", 0))
                rows = d1.query(f"SELECT {pk} AS _pk, * FROM {table} WHERE {pk} > ? ORDER BY {pk} LIMIT ?", (cur, min(page, left)))
                if not rows: break
                for r in rows:
                    pkv = r.pop("_pk"); r.pop("job_id", None)
                    cols = list(r)
                    if table == "jobs":
                        # 임대 중이던 작업은 대기로 돌려 로컬 워커가 다시 가져가게 한다
                        if r.get("status") == "leased": r["status"] = "pending"
                        r.pop("lease_owner", None); r.pop("lease_until", None)
                        cols = list(r)
                        sets = ",".join(f"{c}=excluded.{c}" for c in cols if c not in ("service", "kind", "key", "created_at"))
                        db.query(f"INSERT INTO jobs({','.join(cols)}) VALUES ({','.join('?' * len(cols))}) ON CONFLICT(service,kind,key) DO UPDATE SET {sets} WHERE jobs.status='pending'", [r[c] for c in cols])
                    else:
                        db.query(f"INSERT OR IGNORE INTO docs({','.join(cols)}) VALUES ({','.join('?' * len(cols))})", [r[c] for c in cols])
                    cur = pkv
                db.set_state(f"import_{table}_cursor", cur)
                left -= len(rows); got += len(rows)
                db.set_state(bkey, int(db.get_state(bkey, 0)) + len(rows))
    except Exception as e:
        log(f"[import d1] 중단 {type(e).__name__}: {str(e)[:160]} (다음 실행에서 이어 받습니다)")
    return got


def backup(db, dest, log=print):
    try:
        db.backup_to(dest)
        log(f"[backup] {dest}")
        return True
    except Exception as e:
        log(f"[backup] 실패 {type(e).__name__}: {str(e)[:120]}")
        return False
