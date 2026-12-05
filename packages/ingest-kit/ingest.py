#!/usr/bin/env python3
"""Let's 수집 도구 CLI (로컬 우선).
  python3 ingest.py status [law|insu] [--remote] | probe law | seed law|insu | run law|insu [--max N] [--delay S] [--forever]
  python3 ingest.py sync [law|insu] [--budget N]      # 끝난 단위를 R2·D1 로 올림(한도 안에서, 실패하면 다음에 이어서)
  python3 ingest.py backup [law|insu]              # 외부 호출 없이 큐를 볼트에 백업
  python3 ingest.py import-d1 [law|insu]              # D1 에 이미 있는 작업·문서를 로컬로 한 번 가져옴
작업 큐·결과는 항상 이 기기의 로컬 SQLite·볼트에 먼저 쌓이므로 외부 서비스 한도·장애와 무관하게 수집이 계속된다."""
import argparse, fcntl, os, plistlib, socket, subprocess, sys, time, urllib.request, json
from pathlib import Path
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ingest.d1 import D1
from ingest.localdb import LocalDB
from ingest import sync as syncmod
from ingest.queue import Queue
from ingest import worker
from ingest.adapters import law, insu

VAULT_ROOT = "/Volumes/My Passport for Mac/LETS_DATA_VAULT"
BUCKETS = {"law": "letslaw-text", "insu": "letsinsu-text"}

def vault_dir(svc):
    configured = os.environ.get("INGEST_VAULT_ROOT")
    if configured:
        root = Path(configured)
        expected_uuid = os.environ.get("INGEST_VAULT_UUID")
        try:
            info = plistlib.loads(subprocess.check_output(
                ["/usr/sbin/diskutil", "info", "-plist", str(root.parent)],
                stderr=subprocess.DEVNULL, timeout=10,
            ))
            base = root / "services" / svc / "data" / "ingest"
            if (not expected_uuid or info.get("VolumeUUID") != expected_uuid
                    or info.get("MountPoint") != str(root.parent)
                    or not root.is_dir() or base.resolve() != base
                    or not base.parent.is_dir()
                    or base.parent.stat().st_dev != root.parent.stat().st_dev):
                raise ValueError("외장 볼트 UUID·마운트·서비스 경로 불일치")
            base.mkdir(mode=0o700, exist_ok=True)
            return str(base)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            raise SystemExit(f"외장 볼트 확인 실패: {exc}") from exc
    base = os.path.join(VAULT_ROOT, "services", f"lets{svc}") if os.path.isdir(VAULT_ROOT) else os.path.expanduser(f"~/lets_vault/lets{svc}")
    os.makedirs(base, exist_ok=True)
    return base

QUEUE_ROOT = os.path.expanduser(os.environ.get("INGEST_QUEUE_DIR", "~/lets_queue"))

def local_db(svc):
    """작업 큐 파일은 내장 SSD 에 둔다(외장하드가 빠져도 큐가 갈라지지 않도록). 백업은 sync 때 볼트로 복사한다."""
    return LocalDB(os.path.join(QUEUE_ROOT, f"{svc}.sqlite"))

def make_store(svc, vault):
    """수집 결과는 항상 볼트(text_out)에 먼저 저장한다. R2 업로드는 sync 단계에서 한다."""
    from ingest.r2 import LocalStore
    return LocalStore(os.path.join(vault, "text_out"))

def make_r2(svc):
    if not os.environ.get("R2_ACCESS_KEY_ID"): return None
    from ingest.r2 import R2
    return R2(BUCKETS[svc])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["status", "probe", "seed", "run", "backup", "sync", "import-d1"])
    ap.add_argument("svc", nargs="?", choices=["law", "insu"])
    ap.add_argument("--max", type=int); ap.add_argument("--delay", type=float, default=0.3)
    ap.add_argument("--batch", type=int, default=1); ap.add_argument("--forever", action="store_true")
    ap.add_argument("--remote", action="store_true"); ap.add_argument("--budget", type=int)
    a = ap.parse_args()
    wid = f"{socket.gethostname()}-{os.getpid()}"
    if a.cmd == "probe":
        law.probe(); return
    if a.cmd in ("sync", "backup", "import-d1"):
        services = [a.svc] if a.svc else ["law", "insu"]
        os.makedirs(QUEUE_ROOT, exist_ok=True)
        with open(os.path.join(QUEUE_ROOT, ".publish.lock"), "a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                print("큐 백업·동기화 작업이 이미 실행 중입니다.")
                return
            for svc in services:
                db = local_db(svc)
                if a.cmd == "import-d1":
                    options = {"read_budget": a.budget} if a.budget is not None else {}
                    adapter = law if svc == "law" else insu
                    n = syncmod.import_d1(db, D1(), service=adapter.SERVICE,
                                          text_root=os.path.join(vault_dir(svc), "text_out"), **options)
                    print(f"[{svc}] D1 → 로컬 {n}행")
                    continue
                vault = vault_dir(svc)
                if not syncmod.backup(db, os.path.join(vault, "queue_backup", f"{svc}.sqlite")):
                    raise SystemExit("외장 볼트 큐 백업 실패")
                if a.cmd == "backup":
                    continue
                r2n, r2f = syncmod.sync_r2(db, os.path.join(vault, "text_out"), make_r2(svc))
                print(f"[{svc}] R2 업로드 {r2n}건 실패 {r2f}건")
                if os.environ.get("CF_ACCOUNT_ID") and os.environ.get("CF_API_TOKEN"):
                    budget = a.budget if a.budget is not None else syncmod.DEFAULT_D1_ROW_BUDGET
                    j, d = syncmod.sync_d1(db, D1(), row_budget=budget)
                    print(f"[{svc}] D1 반영 작업 {j}행 문서 {d}행")
        return
    if a.cmd == "status":
        for svc in ([a.svc] if a.svc else ["law", "insu"]):
            q = Queue(D1() if a.remote else local_db(svc), wid)
            for r in q.stats(svc): print(f"{r['service']:5} {r['kind']:12} {r['status']:8} {r['n']:>8}  글자 {r['chars']:,}")
            for r in q.d1.query("SELECT worker_id,service,claimed,done,failed,last_seen FROM workers WHERE service LIKE ? ORDER BY last_seen DESC LIMIT 6", (svc + "%",)):
                print(f"  워커 {r['worker_id']} {r['service']} 처리 {r['done']} 실패 {r['failed']} ({int(time.time()-r['last_seen'])}초 전)")
        return
    q = Queue(local_db(a.svc), wid)
    if a.cmd == "seed":
        if os.environ.get("INGEST_VAULT_ROOT"):
            vault_dir(a.svc)
        if a.svc == "law":
            print("seed", law.seed(q))
        else:
            base = "https://raw.githubusercontent.com/pyw31337/insu/insu-archive/insu"
            seed_dir = Path(vault_dir("insu")) / "seed"
            from ingest.r2 import atomic_bytes

            def seed_snapshot(name, fallback):
                path = seed_dir / name
                try:
                    with urllib.request.urlopen(f"{base}/{name}", timeout=12) as response:
                        raw = response.read()
                    data = json.loads(raw)
                    if not isinstance(data, type(fallback)):
                        raise ValueError("보험 시드 형식 변경")
                except (OSError, ValueError):
                    if path.is_file():
                        return json.loads(path.read_bytes())
                    return fallback
                atomic_bytes(path, raw)
                return data

            man = seed_snapshot("source_manifest.json", [])
            cand = seed_snapshot("product_candidates.json", {})
            urls = [(m.get("insurer", ""), m["url"]) for m in man if m.get("enabled", True)]
            links = [(p.get("insurer", ""), l["url"]) for p in cand.get("providers", []) for l in p.get("candidate_links", [])]
            def _get(u): return urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=30).read().decode("utf8", "ignore")
            from ingest.adapters import assoc
            from ingest.adapters import sources
            print("seed", insu.seed(q, urls, links, assoc.menu_urls(_get), sources.seed_urls()))
        return
    adapter = law if a.svc == "law" else insu
    vault = vault_dir(a.svc)
    store = make_store(a.svc, vault)
    with open(os.path.join(QUEUE_ROOT, f".{a.svc}.collector.lock"), "a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"[{a.svc}] 수집 작업이 이미 실행 중입니다.")
            return
        worker.run(adapter, q, store, vault, batch=a.batch, delay=a.delay,
                   max_jobs=a.max, idle_exit=not a.forever)

if __name__ == "__main__":
    main()
