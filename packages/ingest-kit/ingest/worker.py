"""범용 워커 루프. 서비스별 어댑터가 kinds 와 handle(job, ctx) 를 제공한다. handle 은 결과 dict(done 필드) 또는 None 을 돌려준다."""
import os, socket, time, traceback

class Ctx:
    def __init__(self, queue, store, vault, delay):
        self.queue, self.store, self.vault, self.delay = queue, store, vault, delay
        self._last = 0.0
    def throttle(self):
        wait = self.delay - (time.time() - self._last)
        if wait > 0: time.sleep(wait)
        self._last = time.time()

def run(adapter, queue, store, vault, batch=10, delay=0.3, max_jobs=None, idle_exit=True, log=print):
    ctx = Ctx(queue, store, vault, delay)
    host = socket.gethostname()
    claimed = done = failed = 0
    idle = 0
    while max_jobs is None or claimed < max_jobs:
        jobs = queue.claim(adapter.SERVICE, adapter.KINDS, batch)
        if not jobs:
            idle += 1
            if idle_exit and idle >= 2: break
            time.sleep(20); continue
        idle = 0
        for j in jobs:
            claimed += 1
            try:
                res = adapter.handle(j, ctx)
                queue.done(j["job_id"], **(res or {}))
                done += 1
            except Exception as e:
                failed += 1
                msg = f"{type(e).__name__}: {e}"
                queue.fail(j["job_id"], msg, retry="404" not in msg)
                log(f"[fail] {j['kind']} {j['key']} {msg[:120]}")
                if os.environ.get("INGEST_DEBUG"): traceback.print_exc()
        queue.heartbeat(adapter.SERVICE, host, claimed, done, failed)
        log(f"[{adapter.SERVICE}] claimed={claimed} done={done} failed={failed}")
    queue.heartbeat(adapter.SERVICE, host, claimed, done, failed, "finished")
    return claimed, done, failed
