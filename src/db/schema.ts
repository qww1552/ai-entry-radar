/**
 * DB 스키마 초안 (요구사항 7.4 기준).
 *
 * 원칙
 * - raw_responses 는 불변: INSERT 만 한다. 지표·판정은 언제든 원본에서 재계산한다.
 * - 웹 앱은 파생 테이블만 읽는다. 사용자 요청 경로에서 외부 API를 부르지 않는다.
 * - 네이버 ratio 는 "같은 요청 안에서만" 비교 가능하므로 request_group_id 를 항상 함께 저장한다.
 * - week_start 는 GenRank 주차 시작일 (date).
 */
import {
  pgTable, pgEnum, bigserial, text, jsonb, timestamp, date, integer,
  doublePrecision, boolean, primaryKey, uniqueIndex, index, uuid,
} from "drizzle-orm/pg-core";

export const sourceEnum = pgEnum("source", ["genrank", "naver"]);
export const matchQualityEnum = pgEnum("match_quality", ["exact", "partial", "proxy"]);
export const verdictEnum = pgEnum("verdict", ["open", "closing", "cooling", "locked", "hold"]);
export const runStatusEnum = pgEnum("run_status", ["running", "completed", "failed", "skipped"]);
export const citationTypeEnum = pgEnum("citation_type", [
  "portal", "social", "community", "directory", "shopping", "media", "reference", "public", "other",
]);

// ── 원본 ────────────────────────────────────────────────────────────────

export const rawResponses = pgTable("raw_responses", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  source: sourceEnum("source").notNull(),
  endpoint: text("endpoint").notNull(),
  params: jsonb("params").notNull(),
  requestKey: text("request_key").notNull(),
  /** 네이버: 같은 요청으로 받은 값끼리만 비교하기 위한 묶음 id */
  requestGroupId: uuid("request_group_id"),
  batchRunId: integer("batch_run_id"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  httpStatus: integer("http_status").notNull(),
  etag: text("etag"),
  stale: boolean("stale").notNull().default(false), // X-GenRank-Stale
  body: jsonb("body").notNull(),
}, (t) => [
  index("raw_responses_endpoint_idx").on(t.source, t.endpoint, t.fetchedAt),
  /** 같은 원본 파일을 두 번 넣지 않기 위한 키 (endpoint + 정렬된 params 의 해시) */
  uniqueIndex("raw_responses_request_key").on(t.requestKey),
]);

// ── 기준 정보 ───────────────────────────────────────────────────────────

export const categories = pgTable("categories", {
  genrankKey: text("genrank_key").primaryKey(),
  name: text("name").notNull(),
  parentPath: jsonb("parent_path").$type<string[]>(),
  mapped: boolean("mapped").notNull().default(false),
});

export const categoryMapping = pgTable("category_mapping", {
  genrankKey: text("genrank_key").notNull().references(() => categories.genrankKey),
  naverCid: text("naver_cid").notNull(),
  naverKeywords: jsonb("naver_keywords").$type<string[]>(),
  matchQuality: matchQualityEnum("match_quality").notNull(),
  note: text("note"),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.naverCid] })]);

/** 엔티티 → 브랜드 롤업 결과 (data/brand_aliases.csv, entity_overrides.csv 로 계산, 검토용) */
export const entityBrands = pgTable("entity_brands", {
  entityId: text("entity_id").primaryKey(),
  entityName: text("entity_name").notNull(),
  brand: text("brand").notNull(),
  method: text("method").notNull(),
});

// ── AI 노출 구도 (GenRank) ──────────────────────────────────────────────

/** 브랜드가 언급된 답변 수 (서비스 자리별). answers = 그 주 그 서비스의 전체 답변 수 */
export const weeklyBrandMentions = pgTable("weekly_brand_mentions", {
  genrankKey: text("genrank_key").notNull(),
  weekStart: date("week_start").notNull(),
  brand: text("brand").notNull(),
  slot: text("slot").notNull(),
  mentions: integer("mentions").notNull(),
  answers: integer("answers").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.weekStart, t.brand, t.slot] })]);

export const weeklyAiMetrics = pgTable("weekly_ai_metrics", {
  genrankKey: text("genrank_key").notNull(),
  weekStart: date("week_start").notNull(),
  weighted: boolean("weighted").notNull(),
  hhi: doublePrecision("hhi"),
  effBrands: doublePrecision("eff_brands"),
  cr3: doublePrecision("cr3"),
  newEntrantRate: doublePrecision("new_entrant_rate"),
  rankMobility: doublePrecision("rank_mobility"),
  consensus: doublePrecision("consensus"),
  nAnswers: integer("n_answers").notNull(),
  methodologyVersion: text("methodology_version").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.weekStart, t.weighted] })]);

export const aiTrend = pgTable("ai_trend", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: date("as_of_week").notNull(),
  weighted: boolean("weighted").notNull(),
  slope: doublePrecision("slope"),
  ciLow: doublePrecision("ci_low"),
  ciHigh: doublePrecision("ci_high"),
  nWeeks: integer("n_weeks").notNull(),
  bootstrapIterations: integer("bootstrap_iterations").notNull(),
  bootstrapSeed: integer("bootstrap_seed").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek, t.weighted] })]);

// ── 수요 (네이버) ───────────────────────────────────────────────────────

/** ratio 는 상대 지수 (한 요청 안의 최댓값 = 100). 절대 검색량 아님. */
export const weeklyDemand = pgTable("weekly_demand", {
  genrankKey: text("genrank_key").notNull(),
  naverCid: text("naver_cid").notNull(),
  weekStart: date("week_start").notNull(),
  requestGroupId: uuid("request_group_id").notNull(),
  ratio: doublePrecision("ratio").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.naverCid, t.weekStart, t.requestGroupId] })]);
/* naver_cid 에는 키워드 묶음(proxy 매핑)일 때 "kw:<키워드>" 를 넣는다. */

export const demandMetrics = pgTable("demand_metrics", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: date("as_of_week").notNull(),
  requestGroupId: uuid("request_group_id").notNull(),
  growth8w: doublePrecision("growth_8w"),
  slope8w: doublePrecision("slope_8w"),
  yoy: doublePrecision("yoy"),
  seasonalFlag: boolean("seasonal_flag").notNull().default(false),
  sufficient: boolean("sufficient").notNull().default(false),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek] })]);

// ── 판정과 보조 데이터 ──────────────────────────────────────────────────

export const judgments = pgTable("judgments", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: date("as_of_week").notNull(),
  verdict: verdictEnum("verdict").notNull(),
  holdReason: text("hold_reason"),
  /** 상세 화면이 쓰는 계산 결과 전체 (주차별 값, 원시 건수, 상위 브랜드, 서비스별 매트릭스 등) */
  report: jsonb("report"),
  /** 판정에 쓴 모든 수치와 임계값 스냅샷 (화면의 "원시 건수 펼치기"용) */
  inputs: jsonb("inputs").notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek] })]);

export const openQuestions = pgTable("open_questions", {
  genrankKey: text("genrank_key").notNull(),
  asOfWeek: date("as_of_week").notNull(),
  questionSlug: text("question_slug").notNull(),
  questionText: text("question_text"),
  questionHhi: doublePrecision("question_hhi").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.asOfWeek, t.questionSlug] })]);

export const citationMix = pgTable("citation_mix", {
  genrankKey: text("genrank_key").notNull(),
  weekStart: date("week_start").notNull(),
  type: citationTypeEnum("type").notNull(),
  count: integer("count").notNull(),
  share: doublePrecision("share").notNull(),
}, (t) => [primaryKey({ columns: [t.genrankKey, t.weekStart, t.type] })]);

// ── 운영 ────────────────────────────────────────────────────────────────

export const batchRuns = pgTable("batch_runs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: runStatusEnum("status").notNull().default("running"),
  targetWeek: date("target_week"),
  apiCallsUsed: integer("api_calls_used").notNull().default(0),
  error: text("error"),
});

/** 일·월 한도 관리용 사용량 카운터 (요구사항 7.3) */
export const apiUsage = pgTable("api_usage", {
  source: sourceEnum("source").notNull(),
  day: date("day").notNull(),
  calls: integer("calls").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.source, t.day] })]);

/** 일 한도 안에서 여러 날로 나눠 처리하는 백필 작업 큐 (요구사항 7.3) */
export const fetchQueue = pgTable("fetch_queue", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  source: sourceEnum("source").notNull(),
  endpoint: text("endpoint").notNull(),
  params: jsonb("params").notNull(),
  priority: integer("priority").notNull().default(100),
  attempts: integer("attempts").notNull().default(0),
  doneAt: timestamp("done_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("fetch_queue_dedupe").on(t.source, t.endpoint, t.params)]);
