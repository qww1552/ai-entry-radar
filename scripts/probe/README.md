# Day-1 API probes

Python 3.9+, no dependencies. Keys are read from `.env` at the project root (see `.env.example`)
or from environment variables. Raw responses go to `scripts/probe/out/` (gitignored).

    python3 scripts/probe/genrank_probe.py                  # methodology, models, runs, category list (~10 calls)
    python3 scripts/probe/genrank_probe.py <key> <key> ...  # + deep probe per category (~8 calls + questions counted)
    python3 scripts/probe/naver_probe.py [cat_id ...]       # 5 Shopping Insight calls

Note: GenRank counts every question returned by /questions/results against the quota.
Findings are recorded in docs/api-findings.md.
