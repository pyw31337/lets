"""Wave 0 raw↔라이브 쌍 프로브.

각 URL은 정확히 한 번만 요청한다. 특히 429(rate limit)에서는 재시도하지 않고
rate_limited로 기록해 다음 정기 실행에서 다시 관측한다. 비밀값은 보내지 않는다.
"""
from __future__ import annotations

import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Any, Callable, Mapping, Optional

USER_AGENT = "lets-observability-wave0/1.0"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def probe_url(url: Optional[str], timeout: float = 5.0, opener: Optional[Callable] = None) -> dict[str, Any]:
    if not url:
        return {"url": url, "skipped": True, "ok": False, "status": None, "rate_limited": False, "attempts": 0, "checked_at": _now_iso(), "error": "not_configured"}
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json,text/html,*/*"})
    open_url = opener or urllib.request.urlopen
    started = time.monotonic()
    try:
        with open_url(request, timeout=timeout) as response:
            status = int(getattr(response, "status", 200))
            response.read(65536)
        return {"url": url, "skipped": False, "ok": 200 <= status < 400, "status": status, "rate_limited": status == 429, "attempts": 1, "checked_at": _now_iso(), "latency_ms": round((time.monotonic() - started) * 1000), "error": None}
    except urllib.error.HTTPError as exc:
        # 429 포함 모든 HTTP 오류는 재시도 없이 한 번의 결과로 기록한다.
        return {"url": url, "skipped": False, "ok": False, "status": int(exc.code), "rate_limited": exc.code == 429, "attempts": 1, "checked_at": _now_iso(), "latency_ms": round((time.monotonic() - started) * 1000), "error": f"http_{exc.code}"}
    except Exception as exc:  # 네트워크 오류도 원장 생성을 막지 않는다.
        return {"url": url, "skipped": False, "ok": False, "status": None, "rate_limited": False, "attempts": 1, "checked_at": _now_iso(), "latency_ms": round((time.monotonic() - started) * 1000), "error": type(exc).__name__}


def probe_pair(entry: Mapping[str, Any], timeout: float = 5.0, opener: Optional[Callable] = None) -> dict[str, Any]:
    raw = probe_url(entry.get("raw_url"), timeout=timeout, opener=opener)
    live = probe_url(entry.get("live_url"), timeout=timeout, opener=opener)
    configured = [p for p in (raw, live) if not p["skipped"]]
    return {
        "raw": raw,
        "live": live,
        "pair_ok": bool(configured) and all(p["ok"] for p in configured),
        "rate_limited": any(p["rate_limited"] for p in configured),
        "checked_at": _now_iso(),
    }


def probe_all(entries, timeout: float = 5.0, max_workers: int = 8) -> dict[str, Any]:
    entries = list(entries)
    if not entries:
        return {}
    with ThreadPoolExecutor(max_workers=min(max_workers, len(entries))) as pool:
        results = list(pool.map(lambda entry: probe_pair(entry, timeout=timeout), entries))
    return {entry.get("id"): result for entry, result in zip(entries, results)}
