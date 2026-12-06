"""로컬 → 외부 서비스 동기화. 수집이 한 단위(텍스트 묶음 파일, 완료된 작업)를 끝낸 뒤에만 R2·D1 로 올린다.
- 어느 쪽이든 실패·한도 초과가 나면 조용히 멈추고 다음 실행에서 이어 올린다. 수집은 영향을 받지 않는다.
- D1 쓰기는 하루 예산(행 수)을 정해 두고 그 안에서만 올린다. 무료 한도는 하루 쓰기 10만 행(인덱스 포함)이다.
- 순서: R2 텍스트 → D1 작업·문서 색인(텍스트가 올라간 것만). 색인이 가리키는 파일이 R2 에 없는 상태를 만들지 않는다."""
import os, time
from pathlib import Path

JOB_COLS = ["service", "kind", "key", "payload", "status", "priority", "attempts", "sha256", "text_key", "text_chars", "method", "error", "created_at", "updated_at"]
DOC_COLS = ["service", "doc_id", "title", "issuer", "product", "period_from", "period_to", "text_key", "text_chars", "sha256", "meta", "updated_at"]
DEFAULT_D1_ROW_BUDGET = 7500     # 서비스별 일일 논리 행 예산. D1의 인덱스 쓰기는 별도 계측
DEFAULT_R2_DAILY_PUTS = 500      # 서비스별 일일 요청 시도 수
DEFAULT_R2_DAILY_BYTES = 64 * 1024 * 1024
DEFAULT_D1_READ_BUDGET = 300000   # 하루 D1 읽기 예산(행). 무료 한도 500만


def _today():
    return time.strftime("%Y-%m-%d", time.gmtime())   # D1 한도는 UTC 자정에 초기화


def _quota_hit(e):
    s = str(e)
    return "7500" in s or "free tier" in s or "daily" in s.lower() and "limit" in s.lower()


def _budget_left(db, name, total):
    key = f"{name}:{_today()}"
    return total - int(db.get_state(key, 0)), key


def sync_r2(db, text_root, r2, log=print, max_files=DEFAULT_R2_DAILY_PUTS,
            max_bytes=DEFAULT_R2_DAILY_BYTES):
    """완료된 유닛이 가리키는 압축본만 올린다. 예산은 실패한 요청도 포함한다."""
    if r2 is None or not os.path.isdir(text_root):
        return 0, 0
    puts, put_key = _budget_left(db, "r2_puts", max_files)
    size_left, size_key = _budget_left(db, "r2_bytes", max_bytes)
    if min(puts, size_left) <= 0:
        log("[sync r2] 일일 업로드 예산 소진")
        return 0, 0
    rows = db.query("""
        SELECT text_key, min(updated_at) AS oldest FROM (
            SELECT text_key, updated_at FROM jobs WHERE status='done'
            UNION ALL
            SELECT text_key, updated_at FROM docs
        ) WHERE text_key IS NOT NULL AND text_key != ''
        AND NOT EXISTS (SELECT 1 FROM r2_synced WHERE key=text_key)
        GROUP BY text_key ORDER BY oldest, text_key
    """)
    done = 0
    for row in rows:
        key = row["text_key"]
        relative = Path(key)
        if relative.is_absolute() or ".." in relative.parts or not key.endswith(".json.gz"):
            continue
        path = Path(text_root) / relative
        try:
            if not path.is_file() or path.stat().st_size > size_left:
                continue
            body = path.read_bytes()
            if len(body) > size_left:
                continue
            puts -= 1
            size_left -= len(body)
            db.set_state(put_key, max_files - puts)
            db.set_state(size_key, max_bytes - size_left)
            r2.s3.put_object(Bucket=r2.bucket, Key=key, Body=body,
                             ContentType="application/json", ContentEncoding="gzip")
            db.query("INSERT OR REPLACE INTO r2_synced(key,synced_at) VALUES (?,?)", (key, int(time.time())))
            done += 1
        except Exception as exc:
            log(f"[sync r2] 보류 {key} {type(exc).__name__}")
            return done, 1
        if min(puts, size_left) <= 0:
            break
    return done, 0


def _upsert_sql(table, cols, conflict, n):
    ph = "(" + ",".join("?" * len(cols)) + ")"
    updated = [column for column in cols if column not in conflict]
    sets = ",".join(f"{column}=excluded.{column}" for column in updated)
    differs = " OR ".join(f"{table}.{column} IS NOT excluded.{column}" for column in updated)
    return (
        f"INSERT INTO {table}({','.join(cols)}) VALUES " + ",".join([ph] * n)
        + f" ON CONFLICT({','.join(conflict)}) DO UPDATE SET {sets}"
        + f" WHERE {table}.updated_at <= excluded.updated_at AND ({differs})"
    )


def sync_d1(db, d1, row_budget=DEFAULT_D1_ROW_BUDGET, log=print):
    """압축본 업로드가 확인된 문서·작업만 D1에 반영한다."""
    sent = {"jobs": 0, "docs": 0}
    cooldown = f"d1_quota_hit:{_today()}"
    if db.get_state(cooldown, 0):
        log("[sync d1] UTC 초기화까지 발행 보류")
        return 0, 0
    for table, cols, conflict in (
        ("docs", DOC_COLS, ["service", "doc_id"]),
        ("jobs", JOB_COLS, ["service", "kind", "key"]),
    ):
        per_query = 100 // len(cols)
        eligible = " AND status='done'" if table == "jobs" else ""
        order = ",".join(["updated_at", *conflict])
        while True:
            left, budget_key = _budget_left(db, "d1_rows", row_budget)
            if left <= 0:
                break
            rows = db.query(
                f"SELECT {','.join(cols)} FROM {table} "
                "WHERE (d1_at IS NULL OR d1_at < updated_at) "
                f"AND text_key IN (SELECT key FROM r2_synced){eligible} "
                f"ORDER BY {order} LIMIT ?", (min(left, per_query),),
            )
            if not rows:
                break
            db.set_state(budget_key, row_budget - left + len(rows))
            try:
                d1.query(_upsert_sql(table, cols, conflict, len(rows)), [r[c] for r in rows for c in cols])
            except Exception as exc:
                if _quota_hit(exc):
                    db.set_state(budget_key, row_budget - left)
                    db.set_state(cooldown, 1)
                    log("[sync d1] D1 무료 한도 초과. 로컬 수집은 계속합니다.")
                else:
                    log(f"[sync d1] 보류 {type(exc).__name__}: {str(exc)[:160]}")
                return sent["jobs"], sent["docs"]
            where = " AND ".join(f"{col}=?" for col in conflict)
            for row in rows:
                db.query(f"UPDATE {table} SET d1_at=? WHERE {where} AND updated_at=? AND text_key=?",
                         (row["updated_at"], *(row[c] for c in conflict), row["updated_at"], row["text_key"]))
            sent[table] += len(rows)
    return sent["jobs"], sent["docs"]


def import_d1(db, d1, read_budget=DEFAULT_D1_READ_BUDGET, log=print, page=500, *, service=None, text_root=None):
    """D1 에 이미 쌓인 작업·문서를 로컬로 한 번 가져온다(이어받기 가능). 로컬에서 이미 진행한 작업은 덮지 않는다."""
    left, bkey = _budget_left(db, "d1_reads", read_budget)
    got = 0
    try:
        for table, pk in (("jobs", "job_id"), ("docs", "rowid")):
            cursor_key = f"import_{table}_cursor" if service is None else f"import_{table}_{service}_cursor"
            where = f"{pk} > ?" if service is None else f"{pk} > ? AND service = ?"
            while left > 0:
                cur = int(db.get_state(cursor_key, 0))
                params = (cur, min(page, left)) if service is None else (cur, service, min(page, left))
                rows = d1.query(f"SELECT {pk} AS _pk, * FROM {table} WHERE {where} ORDER BY {pk} LIMIT ?", params)
                if not rows: break
                for r in rows:
                    cur = r.pop("_pk")
                    r.pop("job_id", None)
                    if text_root is not None:
                        key = Path(r.get("text_key") or "")
                        local_text = (not key.is_absolute() and ".." not in key.parts
                                      and (Path(text_root) / key).is_file())
                        if table == "docs" and not local_text:
                            continue
                        if table == "jobs" and not local_text:
                            r.update(status="pending", attempts=0, sha256=None, text_key=None,
                                     text_chars=None, method=None, error=None)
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
                db.set_state(cursor_key, cur)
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
