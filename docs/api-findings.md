# API findings (day-1 probe)

Status as of 2026-12-20. Part A comes from the official docs. Part B is filled in from
real responses after running `scripts/probe/`. Items marked **[verify]** are what the
probes must confirm before we build on them.

Sources:
- GenRank API docs (plain text, full reference): https://www.genrank.com/api/v2/docs.md
- NAVER API HUB overview: https://api.ncloud-docs.com/docs/naver-api-hub-overview
- Shopping Insight categories: https://api.ncloud-docs.com/docs/naver-api-hub-shopping-insight-categories
- Shopping Insight keywords: https://api.ncloud-docs.com/docs/naver-api-hub-shopping-insight-keywords

---

## A. What the docs say

### A1. GenRank

| Item | Finding |
|---|---|
| Base / auth | `GET https://www.genrank.com/api/v2/...`, `Authorization: Bearer grk_…`. No CORS: server-side only. Key is shown once at /api-key (Google sign-in). |
| `language` | Required on data routes (`ko`); `/methodology` defaults to `ko`. |
| Limits | Default 10/min, 100/day, 1,000/month. Contest tier 30/min, 1,000/day, 10,000/month until 2027-01-19 KST. |
| Headers | `X-RateLimit-*` (per minute), `X-Quota-Limit/Remaining` (day), `X-Quota-Month-*`, `Retry-After` on 429/503, `X-GenRank-Stale` (served last good answer, up to 30 days old), strong `ETag` → `If-None-Match` gives 304. Server cache 5 min (`/runs` 60 s). |
| Errors | Body `{error, code}`. 400 `VALIDATION_ERROR`, 401, 403, 404 `NOT_FOUND`/`WEEK_NOT_MEASURED`, 410, 429 `RATE_LIMITED`/`QUOTA_EXCEEDED` (+`retry_after_seconds`, `retry_at`), 500, 503. 301 for merged entities (`redirected_to`). |
| Week | Starts Sunday 00:00 KST. Korean measured **weekly**. A week is final once `/runs` shows `completed`. |

**Q1. Brand-level mention counts: yes, but `/matrix` is a 4-week window, not one week.**
`/categories/{key}/matrix` (`limit` 1–50, default 15; `pin` ≤5): one row per brand, one
cell per surface (`model_id`, `trials`, `mentions`) plus a total. Docs: "Mentions and trials
per surface for the top entities of a category over the 4-week window; counts only." For the
weekly Korean index that is the last four weeks (`window.from_week` / `to_week`). `trials` is
"the category's answers measured on the surface, the same for every row". No `week` param.

So weekly shares/HHI cannot come straight from `/matrix`. Paths to weekly counts:
- **`/questions/{slug}/history` (best for backfill).** `weeks` 1–104, top 10 entities of the
  question (or one `entity`). `points[]`: `week_start, entity_id, model_id, mentioned (boolean), rank`.
  One call per question gives a weekly question×surface×brand mention flag for up to 2 years.
  Weekly brand mentions in a category = Σ questions Σ surfaces `mentioned`. Limit: only each
  question's top 10 brands, so long-tail brands are missing (HHI slightly high).
  `model_id` is NULL on "runs before per-model cells were stored". **[verify]** from which week.
- **`/questions/results`** (`slugs` ≤50): *latest* results only, with `responses[]`
  (`entities` with rank), citations and `cells_4w`. Each returned question counts against
  the quota. Use it weekly from now on for response text, all mentioned brands and citations.
- **`/questions/{slug}/results?week=`**: one question for a chosen past week.
- Fallback: rolling 4-week HHI from weekly `/matrix` snapshots (smoothed, autocorrelated).

**Q3. Sample size.** `mentioned` is a boolean per week×question×surface, which implies one
answer per question per surface per week. **[verify]** with `/matrix.trials` vs 4 × questions.
Weekly answers per category ≈ questions × 6 surfaces (e.g. 10 questions → ~60).

**Q4. Methodology and history (corrects an earlier note).**
- Docs, Conventions: "Rows of different major versions (3.x and 4.x) are not comparable;
  minor versions are." History responses carry the version per week.
- Changelog 2.9.4: the three indexes share one number from 7.0. Korean 4.4 took effect as
  **7.0 from the 2026-12-06 run**, and "**7.0 breaks no comparison: treat 4.x … as continuing
  into 7.x**". 7.1 (entity resolution, minor) from the 2026-12-13 run. So 4.x→7.x weeks are
  comparable; only a 3.x→4.x boundary (if inside our window) breaks a series. **[verify]**
  when Korean 4.0 started, via `/categories/{key}/history`.
- Panel change (2.9.2): **from the 2026-12-06 run Korean measures 6 surfaces**; Google AI Mode
  and Microsoft Copilot left (listed under `retired` in `/models`), weights recomputed. Older
  weeks keep 8 surfaces. For a consistent trend, compute weekly metrics on the **6 surfaces
  that remain** for every week (drop the 2 retired ones from older weeks). The spec's "AI 8곳"
  should read 6.
- With that rule the trend can use earlier weeks too, so the 4-week minimum is not a blocker.
- `/categories/{key}` gives `weeks_measured` and `first_measured_week`.

**Q5. `/runs` (`scope`, `weeks` 1–26):** `status`, `questions_total`,
`questions_completed`, `routes`. Completion time of day is not documented. **[verify]**

Terms: "Source: GenRank.com" attribution; no presenting altered/partial data as GenRank's
findings; no implied endorsement; no re-offering the index as a database; one key per account.

### A2. NAVER API HUB

| Item | Finding |
|---|---|
| Host | `https://naverapihub.apigw.ntruss.com` |
| Auth headers | `X-NCP-APIGW-API-KEY-ID: <Client ID>`, `X-NCP-APIGW-API-KEY: <Client Secret>`, `Content-Type: application/json` on POST |
| Keys | NCP console → Application Services → NAVER API HUB → register application → 인증 정보 (Client ID / Secret). Enable Shopping Insight for the app or calls return 401. |
| Category trend | `POST /shopping/v1/categories`. Body: `startDate`, `endDate` (`yyyy-mm-dd`, from 2017-08-01), `timeUnit` (`date`/`week`/`month`), `category: [{name, param:[cat_id]}]` **≤3**, optional `device` (`pc`/`mo`), `gender` (`m`/`f`), `ages` (`10`…`60`). |
| Keywords in category | `POST /shopping/v1/category/keywords`. `category` is a single code string; `keyword: [{name, param:[one term]}]` ≤5. |
| Response | `{startDate, endDate, timeUnit, results:[{title, category|keyword, data:[{period, ratio}]}]}`. `ratio` max = 100 within the request. |
| Category codes | `cat_id` from the Naver Shopping category URL (docs example: 패션의류 `50000000`, 화장품/미용 `50000002`). There is no code-lookup API: subcategory codes are read from search.shopping.naver.com URLs by hand for the mapping file. |
| Errors | 401 auth / no API permission, 400 bad params, 403 non-HTTPS, 429 daily quota, 500. |

**[verify]** which weekday a `week` period starts on (Naver weeks vs GenRank Sunday weeks),
and that ratio is rescaled per request (probe step 2).

---

## B. Probe results

_Pending: needs `GENRANK_API_KEY` and NAVER API HUB Client ID/Secret._

| # | Question | Result |
|---|---|---|
| 1 | `/matrix` window; weekly counts via question history; NULL `model_id` weeks | |
| 2 | Product category candidates, questions per category | |
| 3 | Trials per question×surface per week → answers per category per week → minimum sample | |
| 4 | Korean weeks available, `methodology_version` per week | |
| 5 | `/runs` completion timing | |
| 6 | Naver auth works; week alignment; ratio rescaling | |
| 7 | 10–20 mapping candidates | |

## C. Design implications so far

1. Weekly shares/HHI: backfill from `/questions/{slug}/history` (1 call per question, up to
   104 weeks), then add `/questions/results` each week for full brand lists, text and
   citations. Keep `/matrix` for the "AI 서비스별 언급 매트릭스" view, labelled as a 4-week window.
2. Restrict every week to the 6 current Korean surfaces so the panel change on 12/06 doesn't
   look like a concentration change.
3. Methodology 4.x→7.x is comparable per GenRank; hold only on a 3.x→4.x break inside the window.
4. Bootstrap needs response-level data: from history flags (question×surface units) or stored
   `/questions/results`. Do heavy backfill before 2027-01-20 while the contest quota is high.
5. Run the batch Monday or later, after `/runs?language=ko` shows `completed` (`completed_at`
   gives the time; Sunday uses default limits).
