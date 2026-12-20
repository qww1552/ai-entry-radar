"""Day-1 GenRank probe (spec section 6, items 1-5 and 7).

Usage:
  python scripts/probe/genrank_probe.py                 # global endpoints + category list
  python scripts/probe/genrank_probe.py KEY [KEY ...]   # plus deep probe of these categories

Call budget: about 6 + 5 per page of categories + 6 per deep-probed category.
With the contest tier (1,000/day) a run with 5 categories stays under ~50 calls.
Raw responses go to scripts/probe/out/; a summary is printed and saved as out/_summary.json.
"""
from __future__ import annotations

import collections
import json
import sys

from _common import OUT, genrank, keys_of

summary: dict = {}


def global_endpoints():
    print("\n== /methodology")
    _, _, m = genrank("/methodology")
    keys_of(m, maxdepth=2)
    summary["methodology"] = {k: m.get(k) for k in ("current", "next", "changelog") if isinstance(m, dict)}

    print("\n== /models")
    _, _, models = genrank("/models")
    keys_of(models, maxdepth=2)
    summary["models"] = models

    print("\n== /runs (weeks=26)")
    _, _, runs = genrank("/runs", weeks=26)
    keys_of(runs, maxdepth=3)
    summary["runs"] = runs


def list_categories(max_pages=5, page=100):
    cats = []
    for i in range(max_pages):
        _, _, body = genrank("/categories", tag=f"categories_p{i}", limit=page, offset=i * page)
        items = body.get("categories") or body.get("items") or body.get("data") or [] if isinstance(body, dict) else body
        if i == 0:
            print("\n== /categories shape")
            keys_of(body, maxdepth=2)
        if not items:
            break
        cats.extend(items)
        if len(items) < page:
            break
    summary["category_count"] = len(cats)
    summary["categories_sample"] = cats[:200]
    print(f"\ncategories fetched: {len(cats)}")
    for c in cats[:200]:
        if isinstance(c, dict):
            print(" ", c.get("key"), "|", c.get("name"), "|", {k: c.get(k) for k in ("question_count", "questions", "weeks_measured", "depth", "parent") if k in c})
    return cats


def deep_category(key: str):
    s: dict = {}
    print(f"\n######## category {key}")
    _, _, detail = genrank(f"/categories/{key}", tag=f"cat_{key}")
    keys_of(detail, maxdepth=2)
    s["detail_keys"] = list(detail.keys()) if isinstance(detail, dict) else None

    _, _, mx = genrank(f"/categories/{key}/matrix", tag=f"matrix_{key}", limit=50)
    print("-- matrix shape")
    keys_of(mx, maxdepth=4)
    s["matrix_sample"] = mx

    _, _, hist = genrank(f"/categories/{key}/history", tag=f"history_{key}", weeks=104, top=10)
    print("-- history shape")
    keys_of(hist, maxdepth=3)
    weeks = _find_list(hist, ("weeks", "editions", "points"))
    s["history_weeks"] = len(weeks) if weeks else None
    if weeks:
        mv = collections.Counter(str(w.get("methodology_version")) for w in weeks if isinstance(w, dict))
        s["history_methodology_versions"] = dict(mv)
        s["history_week_starts"] = [w.get("week_start") for w in weeks if isinstance(w, dict)]

    _, _, rk = genrank(f"/categories/{key}/rankings", tag=f"rankings_{key}", limit=20)
    print("-- rankings shape")
    keys_of(rk, maxdepth=3)

    _, _, qs = genrank(f"/categories/{key}/questions", tag=f"questions_{key}")
    qlist = _find_list(qs, ("questions", "items", "data")) or []
    slugs = [q.get("slug") for q in qlist if isinstance(q, dict) and q.get("slug")]
    s["question_count"] = len(slugs)
    print(f"-- questions: {len(slugs)}")

    if slugs:
        _, _, res = genrank("/questions/results", tag=f"qresults_{key}", slugs=",".join(slugs[:10]))
        print("-- /questions/results shape")
        keys_of(res, maxdepth=4)
        s["answers"] = count_answers(res)
        s["matrix_window"] = mx.get("window") if isinstance(mx, dict) else None
        print("-- matrix window:", s["matrix_window"])

        # Weekly backfill path: one question, a past Korean 7.x week, plus its history.
        slug = slugs[0]
        st, _, wk = genrank(f"/questions/{slug}/results", tag=f"qweek_{slug}_2026-12-06", week="2026-12-06")
        print(f"-- /questions/{slug}/results?week=2026-12-06 -> {st}")
        keys_of(wk, maxdepth=3)
        _, _, qh = genrank(f"/questions/{slug}/history", tag=f"qhistory_{slug}", weeks=104)
        pts = _find_list(qh, ("points", "history", "items", "data")) or []
        vals = collections.Counter(str(p.get("mentioned")) for p in pts if isinstance(p, dict))
        print(f"-- question history points={len(pts)} 'mentioned' values={dict(vals)}  (flag vs count?)")
        s["question_history_mentioned_values"] = dict(vals)
        by_week = collections.defaultdict(set)
        for p in pts:
            if isinstance(p, dict):
                by_week[p.get("week_start")].add(p.get("model_id"))
        s["question_history_models_per_week"] = {w: sorted(map(str, m)) for w, m in sorted(by_week.items())}
        print("-- surfaces per week (None = cross-model rank only):")
        for w, m in sorted(by_week.items()):
            print("   ", w, len(m), sorted(map(str, m))[:8])
    summary.setdefault("deep", {})[key] = s


def count_answers(res):
    """Count responses per question x model, and mentioned entities, to size the weekly sample."""
    out = {"per_question": {}, "per_model_total": collections.Counter(), "status": collections.Counter(),
           "responses_with_entities": 0, "responses_total": 0}
    qs = _find_list(res, ("questions", "results", "items", "data")) or []
    for q in qs:
        if not isinstance(q, dict):
            continue
        per_model = collections.Counter()
        for r in q.get("responses") or []:
            out["responses_total"] += 1
            per_model[r.get("model_id")] += 1
            out["status"][r.get("status")] += 1
            if r.get("entities"):
                out["responses_with_entities"] += 1
        out.setdefault("week_starts", collections.Counter())[str(q.get("week_start"))] += 1
        out["per_question"][q.get("slug") or (q.get("question") or {}).get("slug")] = dict(per_model)
        out["per_model_total"].update(per_model)
    out["per_model_total"] = dict(out["per_model_total"])
    out["status"] = dict(out["status"])
    out["week_starts"] = dict(out.get("week_starts", {}))
    print("   responses:", out["responses_total"], "with entities:", out["responses_with_entities"])
    print("   per model (sampled questions):", out["per_model_total"])
    return out


def _find_list(obj, names):
    if isinstance(obj, list):
        return obj
    if isinstance(obj, dict):
        for n in names:
            if isinstance(obj.get(n), list):
                return obj[n]
        if isinstance(obj.get("data"), dict):
            return _find_list(obj["data"], names)
    return None


if __name__ == "__main__":
    global_endpoints()
    list_categories()
    for k in sys.argv[1:]:
        deep_category(k)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    print(f"\nsummary -> {OUT / '_summary.json'}")
