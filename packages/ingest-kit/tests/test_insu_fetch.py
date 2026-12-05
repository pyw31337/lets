"""보험사 공시 URL 처리 시험(로컬 가짜 서버): HTML 응답 .do 는 페이지로 처리, 한글 URL, 400 재시도(Referer), 빈 페이지는 실패."""
import os, sys, tempfile, threading, urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from ingest.localdb import LocalDB
from ingest.queue import Queue
from ingest.r2 import LocalStore
from ingest import net
from ingest.adapters import insu

PAGE = "<html><title>상품공시</title><table><tr><th>상품</th><th>약관</th></tr><tr><td>무배당 실손의료보험</td><td><a href='/f/terms.pdf'>약관</a></td></tr></table></html>"
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        p = urllib.parse.unquote(self.path)
        if p.startswith("/list.do"): body, ct = PAGE.encode(), "text/html; charset=utf-8"
        elif p.startswith("/한글/상품.do"): body, ct = PAGE.encode(), "text/html"
        elif p.startswith("/empty.do"): body, ct = b"<html><script>render()</script></html>", "text/html"
        elif p.startswith("/need_referer.do"):
            if "Referer" not in self.headers: self.send_response(400); self.end_headers(); return
            body, ct = PAGE.encode(), "text/html"
        else: self.send_response(404); self.end_headers(); return
        self.send_response(200); self.send_header("Content-Type", ct); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
srv = HTTPServer(("127.0.0.1", 0), H); port = srv.server_port
threading.Thread(target=srv.serve_forever, daemon=True).start()
base = f"http://127.0.0.1:{port}"
tmp = tempfile.mkdtemp(); db = LocalDB(os.path.join(tmp, "q.sqlite")); q = Queue(db, "t"); store = LocalStore(os.path.join(tmp, "out"))
class Ctx:
    def __init__(s): s.queue, s.store, s.vault = q, store, tmp
    def throttle(s): pass
ctx = Ctx()
def job(url): return {"job_id": 1, "kind": "doc_url", "key": url, "payload": {"insurer": "시험보험"}, "attempts": 1}
r = insu.handle(job(base + "/list.do"), ctx)
assert r["method"].startswith("page tables=1 files=1") and r["text_chars"] > 10, r
assert os.path.exists(os.path.join(tmp, "out", r["text_key"]))
assert db.query("SELECT key FROM jobs WHERE kind='doc_url'")[0]["key"] == base + "/f/terms.pdf"      # 첨부 링크가 다음 작업으로
r2 = insu.handle(job(base + "/한글/상품.do"), ctx); assert "tables=1" in r2["method"], r2             # 한글 URL
r3 = insu.handle(job(base + "/need_referer.do"), ctx); assert "tables=1" in r3["method"], r3          # 400 → Referer 재시도
try: insu.handle(job(base + "/empty.do"), ctx); raise SystemExit("빈 페이지가 성공 처리됨")
except RuntimeError as e: assert "표·첨부 없음" in str(e)
assert net.quote_url("https://x.kr/한글/a b.do?이름=값") == "https://x.kr/%ED%95%9C%EA%B8%80/a%20b.do?%EC%9D%B4%EB%A6%84=%EA%B0%92"
print("OK insu fetch")
