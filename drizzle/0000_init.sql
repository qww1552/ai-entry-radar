CREATE TABLE `ai_trend` (
	`genrank_key` text NOT NULL,
	`as_of_week` text NOT NULL,
	`weighted` integer NOT NULL,
	`slope` real,
	`ci_low` real,
	`ci_high` real,
	`n_weeks` integer NOT NULL,
	`bootstrap_iterations` integer NOT NULL,
	`bootstrap_seed` integer NOT NULL,
	PRIMARY KEY(`genrank_key`, `as_of_week`, `weighted`)
);
--> statement-breakpoint
CREATE TABLE `batch_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`status` text NOT NULL,
	`target_week` text,
	`api_calls_used` integer DEFAULT 0 NOT NULL,
	`note` text
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`genrank_key` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`mapped` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `category_mapping` (
	`genrank_key` text NOT NULL,
	`naver_cid` text NOT NULL,
	`naver_mode` text NOT NULL,
	`naver_keywords` text,
	`match_quality` text NOT NULL,
	`note` text,
	PRIMARY KEY(`genrank_key`, `naver_cid`)
);
--> statement-breakpoint
CREATE TABLE `citation_mix` (
	`genrank_key` text NOT NULL,
	`as_of_week` text NOT NULL,
	`type` text NOT NULL,
	`count` integer NOT NULL,
	`share` real NOT NULL,
	PRIMARY KEY(`genrank_key`, `as_of_week`, `type`)
);
--> statement-breakpoint
CREATE TABLE `demand_metrics` (
	`genrank_key` text NOT NULL,
	`as_of_week` text NOT NULL,
	`request_group_id` text,
	`growth_8w` real,
	`slope_8w` real,
	`yoy` real,
	`seasonal_flag` integer DEFAULT false NOT NULL,
	`sufficient` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`genrank_key`, `as_of_week`)
);
--> statement-breakpoint
CREATE TABLE `entity_brands` (
	`entity_id` text PRIMARY KEY NOT NULL,
	`entity_name` text NOT NULL,
	`brand` text NOT NULL,
	`method` text NOT NULL,
	`answers` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `judgments` (
	`genrank_key` text NOT NULL,
	`as_of_week` text NOT NULL,
	`verdict` text NOT NULL,
	`hold_reason` text,
	`inputs` text NOT NULL,
	`computed_at` text NOT NULL,
	PRIMARY KEY(`genrank_key`, `as_of_week`)
);
--> statement-breakpoint
CREATE TABLE `open_questions` (
	`genrank_key` text NOT NULL,
	`as_of_week` text NOT NULL,
	`question_slug` text NOT NULL,
	`question_text` text,
	`question_hhi` real NOT NULL,
	`answers` integer NOT NULL,
	PRIMARY KEY(`genrank_key`, `as_of_week`, `question_slug`)
);
--> statement-breakpoint
CREATE TABLE `raw_index` (
	`request_key` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`endpoint` text NOT NULL,
	`params` text NOT NULL,
	`request_group_id` text,
	`fetched_at` text NOT NULL,
	`http_status` integer NOT NULL,
	`etag` text,
	`stale` integer DEFAULT false NOT NULL,
	`r2_key` text NOT NULL,
	`body_sha256` text NOT NULL,
	`bytes` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `raw_index_endpoint_idx` ON `raw_index` (`source`,`endpoint`,`fetched_at`);--> statement-breakpoint
CREATE TABLE `weekly_ai_metrics` (
	`genrank_key` text NOT NULL,
	`week_start` text NOT NULL,
	`weighted` integer NOT NULL,
	`hhi` real,
	`eff_brands` real,
	`eff_ci_low` real,
	`eff_ci_high` real,
	`cr3` real,
	`new_entrant_rate` real,
	`rank_mobility` real,
	`consensus` real,
	`n_answers` integer NOT NULL,
	`methodology_version` text,
	PRIMARY KEY(`genrank_key`, `week_start`, `weighted`)
);
--> statement-breakpoint
CREATE TABLE `weekly_brand_mentions` (
	`genrank_key` text NOT NULL,
	`week_start` text NOT NULL,
	`brand` text NOT NULL,
	`slot` text NOT NULL,
	`mentions` integer NOT NULL,
	`answers` integer NOT NULL,
	PRIMARY KEY(`genrank_key`, `week_start`, `brand`, `slot`)
);
--> statement-breakpoint
CREATE TABLE `weekly_demand` (
	`genrank_key` text NOT NULL,
	`naver_cid` text NOT NULL,
	`week_start` text NOT NULL,
	`request_group_id` text NOT NULL,
	`ratio` real NOT NULL,
	PRIMARY KEY(`genrank_key`, `naver_cid`, `week_start`, `request_group_id`)
);
