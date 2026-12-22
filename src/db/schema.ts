/**
 * Cloudflare D1 (SQLite) 스키마. 마이그레이션은 drizzle-kit 으로 만들고 `wrangler d1 migrations apply` 로 적용한다.
 *
 * 저장 구조
 * - 원본 응답 본문: R2 버킷(ai-entry-radar-raw)에 받은 그대로 JSON 파일 하나씩. 바꾸지 않는다 (불변).
 *   raw_index 는 그 목록과 메타데이터 (어떤 요청을 언제 받았는지, 상태 코드, ETag, 해시).
 * - 지표·판정: 원본에서 매번 다시 계산해 아래 파생 테이블을 통째로 바꾼다.
 * - 웹 화면은 빌드 시점의 계산 결과(data/derived/feed.json)만 읽는다. 방문자 요청 경로에 DB·API 호출이 없다.
 * - 네이버 ratio 는 "같은 요청 안에서만" 비교 가능하므로 request_group_id 를 함께 저장한다.
 */
import { sqliteTable, text, integer, real, primaryKey, index } from "drizzle-orm/sqlite-core";

// ── 원본 목록 ───────────────────────────────────────────────────────────

export const rawIndex = sqliteTable("raw_index", {
  /** sha256(source, endpoint, 정렬된 params) */
  requestKey: text("request_key").primaryKey(),
  source: text("source", { enum: ["genrank", "naver"] }).notNull(),
  endpoint: text("endpoint").notNull(),
  params: text("params", { mode: "json" }).notNull(),
  requestGroupId: text("request_group_id"),
  fetchedAt: text("fetched_at").notNull(),
  httpStatus: integer("http_status").notNull(),
  etag: text("etag"),
  stale: integer("stale", { mode: "boolean" }).notNull().default(false),
  /** R2 객체 키 (RAW_DIR 안의 상대 경로와 같음) */
  r2Key: text("r2_key").notNull(),
  bodySha256: text("body_sha256").notNull(),
  bytes: integer("bytes").notNull(),
}, (t) => [index("raw_index_endpoint_idx").on(t.source, t.endpoint, t.fetchedAt)]);

// ── 기준 정보 ───────────────────────────────────────────────────────────

export const categories = sqliteTable("categories", {
  genrankKey: text("genrank_key").primaryKey(),
  name: text("name").notNull(),
  mapped: integer("mapped", { mode: "boolean" }).notNull().default(false),
});

export const categoryMapping = sqliteTable("category_mapping", {
  genrankKey: text("genrank_key").notNull(),
  naverCid: text("naver_cid").notNull(),
  naverMode: text("naver_mode").notNull(),
  naverKeywords: text("naver_keywords", { mode: "json" }).$type<string[]>(),
  matchQuality: text("match_quality", { enum: ["exact", "partial", "proxy"] }).notNull(),
  note: text("note"),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.naverCid] })]);

/** 엔티티 → 브랜드 롤업 결과 (data/brand_aliases.csv, entity_overrides.csv 로 계산) */
export const entityBrands = sqliteTable("entity_brands", {
  entityId: text("entity_id").primaryKey(),
  entityName: text("entity_name").notNull(),
  brand: text("brand").notNull(),
  method: text("method").notNull(),
  answers: integer("answers").notNull(),
});

// ── AI 노출 구도 (GenRank) ──────────────────────────────────────────────

/** 브랜드가 언급된 답변 수 (서비스 자리별). answers = 그 주 그 서비스의 전체 답변 수 */
export const weeklyBrandMentions = sqliteTable("weekly_brand_mentions", {
  genrankKey: text("genrank_key").notNull(),
  weekStart: text("week_start").notNull(),
  brand: text("brand").notNull(),
  slot: text("slot").notNull(),
  mentions: integer("mentions").notNull(),
  answers: integer("answers").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.weekStart, t.brand, t.slot] })]);

export const weeklyAiMetrics = sqliteTable("weekly_ai_metrics", {
  genrankKey: text("genrank_key").notNull(),
  weekStart: text("week_start").notNull(),
  weighted: integer("weighted", { mode: "boolean" }).notNull(),
  hhi: real("hhi"),
  effBrands: real("eff_brands"),
  effCiLow: real("eff_ci_low"),
  effCiHigh: real("eff_ci_high"),
  cr3: real("cr3"),
  newEntrantRate: real("new_entrant_rate"),
  rankMobility: real("rank_mobility"),
  consensus: real("consensus"),
  nAnswers: integer("n_answers").notNull(),
  methodologyVersion: text("methodology_version"),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.weekStart, t.weighted] })]);

export const aiTrend = sqliteTable("ai_trend", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: text("as_of_week").notNull(),
  weighted: integer("weighted", { mode: "boolean" }).notNull(),
  slope: real("slope"),
  ciLow: real("ci_low"),
  ciHigh: real("ci_high"),
  nWeeks: integer("n_weeks").notNull(),
  bootstrapIterations: integer("bootstrap_iterations").notNull(),
  bootstrapSeed: integer("bootstrap_seed").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek, t.weighted] })]);

// ── 수요 (네이버) ───────────────────────────────────────────────────────

/** ratio 는 상대 지수 (한 요청 안의 최댓값 = 100). 절대 검색량 아님. 키워드 묶음은 naver_cid 에 "kw:<키워드>" */
export const weeklyDemand = sqliteTable("weekly_demand", {
  genrankKey: text("genrank_key").notNull(),
  naverCid: text("naver_cid").notNull(),
  weekStart: text("week_start").notNull(),
  requestGroupId: text("request_group_id").notNull(),
  ratio: real("ratio").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.naverCid, t.weekStart, t.requestGroupId] })]);

export const demandMetrics = sqliteTable("demand_metrics", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: text("as_of_week").notNull(),
  requestGroupId: text("request_group_id"),
  growth8w: real("growth_8w"),
  slope8w: real("slope_8w"),
  yoy: real("yoy"),
  seasonalFlag: integer("seasonal_flag", { mode: "boolean" }).notNull().default(false),
  sufficient: integer("sufficient", { mode: "boolean" }).notNull().default(false),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek] })]);

// ── 판정과 보조 데이터 ──────────────────────────────────────────────────

export const judgments = sqliteTable("judgments", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: text("as_of_week").notNull(),
  verdict: text("verdict", { enum: ["open", "closing", "cooling", "locked", "hold"] }).notNull(),
  holdReason: text("hold_reason"),
  /** 판정에 쓴 수치와 임계값 스냅샷 */
  inputs: text("inputs", { mode: "json" }).notNull(),
  computedAt: text("computed_at").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek] })]);

export const openQuestions = sqliteTable("open_questions", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: text("as_of_week").notNull(),
  questionSlug: text("question_slug").notNull(),
  questionText: text("question_text"),
  questionHhi: real("question_hhi").notNull(),
  answers: integer("answers").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek, t.questionSlug] })]);

export const citationMix = sqliteTable("citation_mix", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: text("as_of_week").notNull(),
  type: text("type").notNull(),
  count: integer("count").notNull(),
  share: real("share").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek, t.type] })]);

// ── 운영 ────────────────────────────────────────────────────────────────

export const batchRuns = sqliteTable("batch_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  status: text("status", { enum: ["running", "completed", "failed", "skipped"] }).notNull(),
  targetWeek: text("target_week"),
  apiCallsUsed: integer("api_calls_used").notNull().default(0),
  note: text("note"),
});
