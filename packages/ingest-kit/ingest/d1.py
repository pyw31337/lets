"""Cloudflare D1 REST 클라이언트(작업 큐 저장소). 환경변수: CF_ACCOUNT_ID, CF_API_TOKEN(D1 편집 권한), INGEST_D1_ID."""
import json, os, time, urllib.request, urllib.error

class D1:
    def __init__(self, account=None, token=None, db=None):
        self.account = account or os.environ["CF_ACCOUNT_ID"]
        self.token = token or os.environ["CF_API_TOKEN"]
        self.db = db or os.environ.get("INGEST_D1_ID", "a3f43d6d-9412-49fb-8144-6214faa1b237")
        self.url = f"https://api.cloudflare.com/client/v4/accounts/{self.account}/d1/database/{self.db}/query"

    def query(self, sql, params=()):
        body = json.dumps({"sql": sql, "params": list(params)}).encode()
        for attempt in range(5):
            req = urllib.request.Request(self.url, data=body, method="POST", headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    d = json.load(r)
                if not d.get("success"):
                    raise RuntimeError(str(d.get("errors"))[:300])
                return d["result"][0].get("results") or []
            except urllib.error.HTTPError as e:
                detail = e.read()
                if b"free tier" in detail.lower() and b"limit" in detail.lower():
                    raise RuntimeError("D1 free tier daily limit") from e
                if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                    time.sleep(2 ** attempt); continue
                raise RuntimeError(f"D1 HTTP {e.code}: {detail[:200]!r}")
            except urllib.error.URLError:
                if attempt < 4: time.sleep(2 ** attempt); continue
                raise
