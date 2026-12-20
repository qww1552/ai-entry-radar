"""Day-1 NAVER API HUB probe (spec section 6, item 6).

Usage:
  python scripts/probe/naver_probe.py [CID ...]

Checks: auth headers work, shopping category trend path and body, weekly period
alignment (which weekday a 'week' starts on), how far back data goes, and that
ratio is rescaled per request (so values from different requests are not comparable).
Uses about 5 calls of the 50,000/month Shopping Insight quota.
"""
from __future__ import annotations

import datetime as dt
import sys

from _common import naver

# Naver Shopping top-level category codes (cat_id in shopping URLs). 50000000 and
# 50000002 appear in the official example; the rest are the usual top-level ids and
# are verified by this probe (an unknown code returns empty data or an error).
TOP = {
    "50000000": "패션의류", "50000001": "패션잡화", "50000002": "화장품/미용",
    "50000003": "디지털/가전", "50000004": "가구/인테리어", "50000005": "출산/육아",
    "50000006": "식품", "50000007": "스포츠/레저", "50000008": "생활/건강",
}


def cat_req(cids, start, end, unit="week"):
    return {
        "startDate": start, "endDate": end, "timeUnit": unit,
        "category": [{"name": TOP.get(c, c), "param": [c]} for c in cids],
    }


def show(body, n=3):
    for r in (body or {}).get("results", []):
        data = r.get("data", [])
        print(f"   {r.get('title')}: points={len(data)} first={data[:1]} last={data[-n:]}")


if __name__ == "__main__":
    cids = sys.argv[1:] or ["50000002", "50000003", "50000008"]
    today = dt.date.today()
    end = (today - dt.timedelta(days=1)).isoformat()

    print("== 1. categories, weekly, last ~2 years, up to 3 codes (auth + path check)")
    st, body = naver("/shopping/v1/categories", cat_req(cids[:3], (today - dt.timedelta(days=730)).isoformat(), end),
                     tag="naver_categories_weekly")
    show(body)
    pts = (body.get("results") or [{}])[0].get("data", []) if isinstance(body, dict) else []
    if pts:
        d0 = dt.date.fromisoformat(pts[0]["period"])
        print(f"   week period starts on: {d0.strftime('%A')}")

    print("\n== 2. same first code alone (ratio rescales per request?)")
    st, solo = naver("/shopping/v1/categories", cat_req(cids[:1], (today - dt.timedelta(days=730)).isoformat(), end),
                     tag="naver_categories_solo")
    show(solo)

    print("\n== 3. earliest data (2017-08-01 ~ 2017-10-31, monthly)")
    st, early = naver("/shopping/v1/categories", cat_req(cids[:1], "2017-08-01", "2017-10-31", "month"),
                      tag="naver_categories_2017")
    show(early)

    print("\n== 4. 4 codes in one request (expect a 400: limit is 3)")
    four = list(TOP)[:4]
    st, b = naver("/shopping/v1/categories", cat_req(four, "2026-11-01", end), tag="naver_categories_4codes")
    print("   status", st, str(b)[:300])

    print("\n== 5. keywords within a category")
    kw = {
        "startDate": (today - dt.timedelta(days=180)).isoformat(), "endDate": end, "timeUnit": "week",
        "category": cids[0],
        "keyword": [{"name": "선크림", "param": ["선크림"]}, {"name": "쿠션", "param": ["쿠션"]}],
    }
    st, body = naver("/shopping/v1/category/keywords", kw, tag="naver_keywords")
    show(body)
