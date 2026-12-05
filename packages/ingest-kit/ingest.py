#!/usr/bin/env python3
"""Let's 수집 도구 CLI.  python3 ingest.py status | probe law | seed law|insu | run law|insu [--max N] [--delay S] [--forever]
맥미니와 아이맥에서 같은 명령을 동시에 돌리면 D1 작업 큐를 나눠 처리한다."""
import argparse, os, socket, sys, time, urllib.request, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ingest.d1 import D1
from ingest.queue import Queue
from ingest import worker
from ingest.adapters import law, insu

VAULT_ROOT = "/Volumes/My Passport for Mac/LETS_DATA_VAULT"
BUCKETS = {"law": "letslaw-text", "insu": "letsinsu-text"}

def vault_dir(svc):
    base = os.path.join(VAULT_ROOT, "services", f"lets{svc}") if os.path.isdir(VAULT_ROOT) else os.path.expanduser(f"~/lets_vault/lets{svc}")
    os.makedirs(base, exist_ok=True)
    return base

def make_store(svc, vault):
    if os.environ.get("R2_ACCESS_KEY_ID"):
        from ingest.r2 import R2
        return R2(BUCKETS[svc])
    from ingest.r2 import LocalStore
    print("[warn] R2 키 없음 → 볼트에 임시 저장(나중에 R2 로 올려야 함)", file=sys.stderr)
    return LocalStore(os.path.join(vault, "text_out"))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["status", "probe", "seed", "run"])
    ap.add_argument("svc", nargs="?", choices=["law", "insu"])
    ap.add_argument("--max", type=int); ap.add_argument("--delay", type=float, default=0.3)
    ap.add_argument("--batch", type=int, default=2); ap.add_argument("--forever", action="store_true")
    a = ap.parse_args()
    wid = f"{socket.gethostname()}-{os.getpid()}"
    if a.cmd == "probe":
        law.probe(); return
    q = Queue(D1(), wid)
    if a.cmd == "status":
        for r in q.stats(a.svc): print(f"{r['service']:5} {r['kind']:12} {r['status']:8} {r['n']:>8}  글자 {r['chars']:,}")
        for r in q.d1.query("SELECT worker_id,service,claimed,done,failed,last_seen FROM workers ORDER BY last_seen DESC LIMIT 6"):
            print(f"  워커 {r['worker_id']} {r['service']} 처리 {r['done']} 실패 {r['failed']} ({int(time.time()-r['last_seen'])}초 전)")
        return
    if a.cmd == "seed":
        if a.svc == "law":
            print("seed", law.seed(q))
        else:
            base = "https://raw.githubusercontent.com/pyw31337/insu/insu-archive/insu"
            man = json.load(urllib.request.urlopen(f"{base}/source_manifest.json"))
            cand = json.load(urllib.request.urlopen(f"{base}/product_candidates.json"))
            urls = [(m.get("insurer", ""), m["url"]) for m in man if m.get("enabled", True)]
            links = [(p.get("insurer", ""), l["url"]) for p in cand.get("providers", []) for l in p.get("candidate_links", [])]
            def _get(u): return urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=30).read().decode("utf8", "ignore")
            from ingest.adapters import assoc
            print("seed", insu.seed(q, urls, links, assoc.menu_urls(_get)))
        return
    adapter = law if a.svc == "law" else insu
    q.ensure_indexes()
    vault = vault_dir(a.svc)
    store = make_store(a.svc, vault)
    while True:
        c, d, f = worker.run(adapter, q, store, vault, batch=a.batch, delay=a.delay, max_jobs=a.max, idle_exit=not a.forever)
        if not a.forever or a.max: break
        time.sleep(60)

if __name__ == "__main__":
    main()
