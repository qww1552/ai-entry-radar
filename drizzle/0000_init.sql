CREATE TYPE "public"."citation_type" AS ENUM('portal', 'social', 'community', 'directory', 'shopping', 'media', 'reference', 'public', 'other');--> statement-breakpoint
CREATE TYPE "public"."match_quality" AS ENUM('exact', 'partial', 'proxy');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'completed', 'failed', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."source" AS ENUM('genrank', 'naver');--> statement-breakpoint
CREATE TYPE "public"."verdict" AS ENUM('open', 'closing', 'cooling', 'locked', 'hold');--> statement-breakpoint
CREATE TABLE "ai_trend" (
	"genrank_key" text NOT NULL,
	"as_of_week" date NOT NULL,
	"weighted" boolean NOT NULL,
	"slope" double precision,
	"ci_low" double precision,
	"ci_high" double precision,
	"n_weeks" integer NOT NULL,
	"bootstrap_iterations" integer NOT NULL,
	"bootstrap_seed" integer NOT NULL,
	CONSTRAINT "ai_trend_genrank_key_as_of_week_weighted_pk" PRIMARY KEY("genrank_key","as_of_week","weighted")
);
--> statement-breakpoint
CREATE TABLE "api_usage" (
	"source" "source" NOT NULL,
	"day" date NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "api_usage_source_day_pk" PRIMARY KEY("source","day")
);
--> statement-breakpoint
CREATE TABLE "batch_runs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"target_week" date,
	"api_calls_used" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"genrank_key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"parent_path" jsonb,
	"mapped" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_mapping" (
	"genrank_key" text NOT NULL,
	"naver_cid" text NOT NULL,
	"naver_keywords" jsonb,
	"match_quality" "match_quality" NOT NULL,
	"note" text,
	CONSTRAINT "category_mapping_genrank_key_naver_cid_pk" PRIMARY KEY("genrank_key","naver_cid")
);
--> statement-breakpoint
CREATE TABLE "citation_mix" (
	"genrank_key" text NOT NULL,
	"week_start" date NOT NULL,
	"type" "citation_type" NOT NULL,
	"count" integer NOT NULL,
	"share" double precision NOT NULL,
	CONSTRAINT "citation_mix_genrank_key_week_start_type_pk" PRIMARY KEY("genrank_key","week_start","type")
);
--> statement-breakpoint
CREATE TABLE "demand_metrics" (
	"genrank_key" text NOT NULL,
	"as_of_week" date NOT NULL,
	"request_group_id" uuid NOT NULL,
	"growth_8w" double precision,
	"slope_8w" double precision,
	"yoy" double precision,
	"seasonal_flag" boolean DEFAULT false NOT NULL,
	"sufficient" boolean DEFAULT false NOT NULL,
	CONSTRAINT "demand_metrics_genrank_key_as_of_week_pk" PRIMARY KEY("genrank_key","as_of_week")
);
--> statement-breakpoint
CREATE TABLE "entity_brands" (
	"entity_id" text PRIMARY KEY NOT NULL,
	"entity_name" text NOT NULL,
	"brand" text NOT NULL,
	"method" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fetch_queue" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" "source" NOT NULL,
	"endpoint" text NOT NULL,
	"params" jsonb NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"done_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "judgments" (
	"genrank_key" text NOT NULL,
	"as_of_week" date NOT NULL,
	"verdict" "verdict" NOT NULL,
	"hold_reason" text,
	"report" jsonb,
	"inputs" jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "judgments_genrank_key_as_of_week_pk" PRIMARY KEY("genrank_key","as_of_week")
);
--> statement-breakpoint
CREATE TABLE "open_questions" (
	"genrank_key" text NOT NULL,
	"as_of_week" date NOT NULL,
	"question_slug" text NOT NULL,
	"question_text" text,
	"question_hhi" double precision NOT NULL,
	CONSTRAINT "open_questions_genrank_key_as_of_week_question_slug_pk" PRIMARY KEY("genrank_key","as_of_week","question_slug")
);
--> statement-breakpoint
CREATE TABLE "raw_responses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" "source" NOT NULL,
	"endpoint" text NOT NULL,
	"params" jsonb NOT NULL,
	"request_key" text NOT NULL,
	"request_group_id" uuid,
	"batch_run_id" integer,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"http_status" integer NOT NULL,
	"etag" text,
	"stale" boolean DEFAULT false NOT NULL,
	"body" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weekly_ai_metrics" (
	"genrank_key" text NOT NULL,
	"week_start" date NOT NULL,
	"weighted" boolean NOT NULL,
	"hhi" double precision,
	"eff_brands" double precision,
	"cr3" double precision,
	"new_entrant_rate" double precision,
	"rank_mobility" double precision,
	"consensus" double precision,
	"n_answers" integer NOT NULL,
	"methodology_version" text NOT NULL,
	CONSTRAINT "weekly_ai_metrics_genrank_key_week_start_weighted_pk" PRIMARY KEY("genrank_key","week_start","weighted")
);
--> statement-breakpoint
CREATE TABLE "weekly_brand_mentions" (
	"genrank_key" text NOT NULL,
	"week_start" date NOT NULL,
	"brand" text NOT NULL,
	"slot" text NOT NULL,
	"mentions" integer NOT NULL,
	"answers" integer NOT NULL,
	CONSTRAINT "weekly_brand_mentions_genrank_key_week_start_brand_slot_pk" PRIMARY KEY("genrank_key","week_start","brand","slot")
);
--> statement-breakpoint
CREATE TABLE "weekly_demand" (
	"genrank_key" text NOT NULL,
	"naver_cid" text NOT NULL,
	"week_start" date NOT NULL,
	"request_group_id" uuid NOT NULL,
	"ratio" double precision NOT NULL,
	CONSTRAINT "weekly_demand_genrank_key_naver_cid_week_start_request_group_id_pk" PRIMARY KEY("genrank_key","naver_cid","week_start","request_group_id")
);
--> statement-breakpoint
ALTER TABLE "category_mapping" ADD CONSTRAINT "category_mapping_genrank_key_categories_genrank_key_fk" FOREIGN KEY ("genrank_key") REFERENCES "public"."categories"("genrank_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fetch_queue_dedupe" ON "fetch_queue" USING btree ("source","endpoint","params");--> statement-breakpoint
CREATE INDEX "raw_responses_endpoint_idx" ON "raw_responses" USING btree ("source","endpoint","fetched_at");--> statement-breakpoint
CREATE UNIQUE INDEX "raw_responses_request_key" ON "raw_responses" USING btree ("request_key");