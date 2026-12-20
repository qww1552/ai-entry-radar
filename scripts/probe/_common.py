"""Shared helpers for the day-1 API probes. Python 3.9+, stdlib only.

Keys come only from environment variables (never hard-coded, never logged):
  GENRANK_API_KEY            grk_...
  NAVER_API_HUB_CLIENT_ID    NAVER API HUB Client ID      (X-NCP-APIGW-API-KEY-ID)
  NAVER_API_HUB_CLIENT_SECRET NAVER API HUB Client Secret (X-NCP-APIGW-API-KEY)

A local .env file next to the repo root is read if present (it is gitignored).
Raw responses are written to scripts/probe/out/ (gitignored) for later review.
"""
from __future__ import annotations

import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(__file__).resolve().parent / "out"

GENRANK_BASE = "https://www.genrank.com/api/v2"
NAVER_BASE = "https://naverapihub.apigw.ntruss.com"

# Contest tier is 30/min; stay well under it.
GENRANK_MIN_INTERVAL_S = 2.5
_last_genrank_call = 0.0

QUOTA_HEADERS = (
    "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset",
    "X-Quota-Limit", "X-Quota-Remaining",
    "X-Quota-Month-Limit", "X-Quota-Month-Remaining",
    "X-GenRank-Stale", "ETag", "Retry-After",
)


def load_dotenv() -> None:
    env = ROOT / ".env"
    if not env.exists():
        return
    for line in env.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def need(name: str) -> str:
    load_dotenv()
    v = os.environ.get(name)
    if not v:
        sys.exit(f"missing env var {name} (set it in .env or the environment)")
    return v


def _save(tag: str, payload: dict) -> pathlib.Path:
    OUT.mkdir(parents=True, exist_ok=True)
    safe = "".join(c if c.isalnum() or c in "-_." else "_" for c in tag)[:120]
    p = OUT / f"{safe}.json"
    p.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return p


def genrank(path: str, tag: str | None = None, **params):
    """GET a GenRank endpoint. Adds language=ko unless given. Returns (status, headers, body)."""
    global _last_genrank_call
    key = need("GENRANK_API_KEY")
    params.setdefault("language", "ko")
    qs = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None}, doseq=True)
    url = f"{GENRANK_BASE}{path}?{qs}"
    wait = GENRANK_MIN_INTERVAL_S - (time.time() - _last_genrank_call)
    if wait > 0:
        time.sleep(wait)
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {key}", "Accept": "application/json"})
    status, headers, raw = _send(req)
    _last_genrank_call = time.time()
    body = _json(raw)
    meta = {h: headers.get(h) for h in QUOTA_HEADERS if headers.get(h) is not None}
    _save(tag or f"genrank{path}", {"url": url, "status": status, "headers": meta, "body": body})
    print(f"[genrank] {status} {path} quota_day_left={meta.get('X-Quota-Remaining')} stale={meta.get('X-GenRank-Stale')}")
    return status, meta, body


def naver(path: str, payload: dict, tag: str | None = None):
    cid = need("NAVER_API_HUB_CLIENT_ID")
    secret = need("NAVER_API_HUB_CLIENT_SECRET")
    req = urllib.request.Request(
        f"{NAVER_BASE}{path}",
        data=json.dumps(payload).encode(),
        method="POST",
        headers={
            "X-NCP-APIGW-API-KEY-ID": cid,
            "X-NCP-APIGW-API-KEY": secret,
            "Content-Type": "application/json",
        },
    )
    status, headers, raw = _send(req)
    body = _json(raw)
    _save(tag or f"naver{path}", {"path": path, "request": payload, "status": status, "body": body})
    print(f"[naver] {status} {path}")
    return status, body


def _send(req):
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.headers, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e.read()


def _json(raw: bytes):
    try:
        return json.loads(raw.decode("utf-8"))
    except Exception:
        return {"_raw": raw.decode("utf-8", "replace")[:2000]}


def keys_of(obj, depth=0, maxdepth=3, prefix=""):
    """Print the shape of a JSON value: field names and types, first list item only."""
    pad = "  " * depth
    if depth > maxdepth:
        return
    if isinstance(obj, dict):
        for k, v in obj.items():
            t = type(v).__name__
            extra = f" len={len(v)}" if isinstance(v, (list, dict)) else f" = {str(v)[:60]!r}"
            print(f"{pad}{prefix}{k}: {t}{extra}")
            if isinstance(v, (dict, list)):
                keys_of(v, depth + 1, maxdepth)
    elif isinstance(obj, list) and obj:
        print(f"{pad}[0]:")
        keys_of(obj[0], depth + 1, maxdepth)
