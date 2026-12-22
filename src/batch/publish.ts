/**
 * 원본과 계산 결과를 Cloudflare 에 올린다.
 *
 * - 원본: D1 raw_index 에 없는 캐시 파일을 모아 gzip JSONL 묶음 하나로 R2 에 올리고, raw_index 에 목록을 추가한다.
 *   (파일마다 wrangler 를 띄우면 느려서 실행 한 번에 묶음 하나). 원본은 바꾸지 않고 추가만 한다.
 * - 계산 결과: D1 파생 테이블을 지우고 다시 채운다 (원본에서 언제든 재계산 가능하므로).
 * - restore: 다른 PC에서 R2 묶음을 내려받아 RAW_DIR 을 복원한다 (지난 주차를 API로 다시 받지 않게).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { getTableConfig, type SQLiteTable } from "drizzle-orm/sqlite-core";
import * as t from "@/db/schema";
import { loadMapping } from "@/lib/mapping";
import { allCached, canonicalParams, rawDir, type RawRecord } from "./rawCache";
import { d1ExecFile, d1Query, lit, r2Get, r2Put } from "./cloudflare";
import type { Feed } from "./compute";

export function requestKey(r: Pick<RawRecord, "source" | "endpoint" | "params">): string {
  return createHash("sha256").update(`${r.source}\n${r.endpoint}\n${canonicalParams(r.params)}`).digest("hex");
}

const MAX_STATEMENT = 80_000; // D1 SQL 문장 최대 100KB (바이트 기준)

/** drizzle 테이블 정의로 INSERT 문을 만든다 (문장 길이 제한에 맞춰 여러 개로 나눔) */
export function insertSql(table: SQLiteTable, rows: Record<string, unknown>[]): string[] {
  if (!rows.length) return [];
  const cfg = getTableConfig(table);
  const cols = cfg.columns.map((c) => ({ prop: Object.entries(table).find(([, v]) => v === c)?.[0] ?? c.name, name: c.name }));
  const head = `INSERT INTO ${cfg.name} (${cols.map((c) => c.name).join(", ")}) VALUES `;
  const out: string[] = [];
  const bytes = (x: string) => Buffer.byteLength(x, "utf8");
  let cur: string[] = [], len = bytes(head);
  for (const r of rows) {
    const v = `(${cols.map((c) => lit(r[c.prop])).join(", ")})`;
    const vb = bytes(v);
    if (cur.length && len + vb + 2 > MAX_STATEMENT) { out.push(head + cur.join(", ") + ";"); cur = []; len = bytes(head); }
    cur.push(v); len += vb + 2;
  }
  if (cur.length) out.push(head + cur.join(", ") + ";");
  return out;
}

function withTempFile<T>(name: string, content: string | Buffer, fn: (file: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "radar-"));
  const file = path.join(dir, name);
  writeFileSync(file, content);
  try { return fn(file); } finally { rmSync(dir, { recursive: true, force: true }); }
}

export async function publishRaw(log: (m: string) => void = console.log) {
  const known = new Set(d1Query<{ k: string }>("select request_key as k from raw_index").map((r) => r.k));
  const bundleKey = `batches/${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl.gz`;
  const lines: string[] = [];
  const rows: (typeof t.rawIndex.$inferInsert)[] = [];
  for await (const { key, text, rec } of allCached()) {
    const k = requestKey(rec);
    if (known.has(k)) continue;
    known.add(k);
    lines.push(JSON.stringify({ key, text }));
    rows.push({
      requestKey: k, source: rec.source, endpoint: rec.endpoint, params: rec.params, requestGroupId: rec.requestGroupId ?? null,
      fetchedAt: rec.fetchedAt, httpStatus: rec.httpStatus, etag: rec.etag ?? null, stale: Boolean(rec.stale),
      r2Key: `${bundleKey}#${key}`, bodySha256: createHash("sha256").update(text).digest("hex"), bytes: Buffer.byteLength(text),
    });
  }
  if (!rows.length) { log("원본: 새로 올릴 파일 없음"); return; }
  const gz = gzipSync(lines.join("\n"));
  try {
    withTempFile("bundle.jsonl.gz", gz, (f) => r2Put(bundleKey, f));
  } catch (err) {
    // 원본 보관이 안 돼도 화면 갱신은 계속한다. raw_index 에 적지 않으므로 다음 실행 때 다시 올린다
    log(`주의: 원본을 R2 에 올리지 못했습니다 (R2 가 켜져 있는지 확인). 원본은 PC의 ${rawDir()} 에만 있습니다.\n${err instanceof Error ? err.message : err}`);
    return;
  }
  withTempFile("raw_index.sql", insertSql(t.rawIndex, rows).join("\n"), (f) => d1ExecFile(f));
  log(`원본: ${rows.length}건을 R2 ${bundleKey} (${(gz.length / 1e6).toFixed(1)}MB) 로 올리고 raw_index 에 기록`);
}

export async function restoreRaw(log: (m: string) => void = console.log) {
  const keys = d1Query<{ r2_key: string }>("select r2_key from raw_index").map((r) => r.r2_key);
  const bundles = [...new Set(keys.map((k) => k.split("#")[0]))];
  let restored = 0;
  for (const b of bundles) {
    const missing = keys.filter((k) => k.startsWith(`${b}#`) && !existsSync(path.join(rawDir(), k.split("#")[1])));
    if (!missing.length) continue;
    const buf = withTempFile("bundle.jsonl.gz", "", (f) => { r2Get(b, f); return readFileSync(f); });
    for (const line of gunzipSync(buf).toString("utf8").split("\n")) {
      if (!line) continue;
      const { key, text } = JSON.parse(line) as { key: string; text: string };
      const dest = path.join(rawDir(), ...key.split("/"));
      if (existsSync(dest)) continue;
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, text);
      restored++;
    }
  }
  log(`원본 복원: ${bundles.length}개 묶음에서 ${restored}개 파일`);
}

export function publishDerived(feed: Feed, log: (m: string) => void = console.log) {
  const now = new Date().toISOString();
  const mapping = loadMapping();
  const derived = [t.categories, t.categoryMapping, t.entityBrands, t.weeklyBrandMentions, t.weeklyAiMetrics, t.aiTrend, t.weeklyDemand, t.demandMetrics, t.judgments, t.openQuestions, t.citationMix];
  const sql: string[] = derived.map((tb) => `DELETE FROM ${getTableConfig(tb).name};`);
  sql.push(...insertSql(t.categories, mapping.map((m) => ({ genrankKey: m.genrankKey, name: m.genrankName, mapped: true }))));
  sql.push(...insertSql(t.categoryMapping, mapping.flatMap((m) => (m.naverMode === "keywords" ? [m.naverCids[0]] : m.naverCids).map((cid) => ({
    genrankKey: m.genrankKey, naverCid: cid, naverMode: m.naverMode, naverKeywords: m.naverKeywords, matchQuality: m.matchQuality, note: m.note,
  })))));
  sql.push(...insertSql(t.entityBrands, feed.entityBrands as unknown as Record<string, unknown>[]));
  for (const r of feed.reports) {
    const key = r.key, th = r.thresholds;
    sql.push(...insertSql(t.weeklyBrandMentions, r.brandSlotCounts.map((b) => ({ genrankKey: key, ...b }))));
    sql.push(...insertSql(t.weeklyAiMetrics, r.weekly.flatMap((w) => ([true, false] as const).map((weighted) => {
      const x = weighted ? w.weighted : w.unweighted;
      return { genrankKey: key, weekStart: w.week, weighted, hhi: x.hhi, effBrands: x.effBrands, effCiLow: x.effCi?.[0] ?? null, effCiHigh: x.effCi?.[1] ?? null, cr3: x.cr3, newEntrantRate: x.newEntrantRate, rankMobility: x.rankMobility, consensus: x.consensus, nAnswers: x.nAnswers, methodologyVersion: w.methodologyVersion };
    }))));
    sql.push(...insertSql(t.aiTrend, ([true, false] as const).map((weighted) => {
      const tr = weighted ? r.trend.weighted : r.trend.unweighted;
      return { genrankKey: key, asOfWeek: r.asOfWeek, weighted, slope: tr.slope, ciLow: tr.ciLow, ciHigh: tr.ciHigh, nWeeks: tr.nWeeks, bootstrapIterations: th.bootstrapIterations, bootstrapSeed: th.bootstrapSeed };
    })));
    if (r.demand.requestGroupId) {
      sql.push(...insertSql(t.weeklyDemand, r.demand.groups.flatMap((g) => g.points.map((p) => ({ genrankKey: key, naverCid: g.code, weekStart: p.week, requestGroupId: r.demand.requestGroupId, ratio: p.ratio })))));
    }
    const dm = r.demand.metrics;
    sql.push(...insertSql(t.demandMetrics, [{ genrankKey: key, asOfWeek: r.asOfWeek, requestGroupId: r.demand.requestGroupId, growth8w: dm.growth8w, slope8w: dm.slope8w, yoy: dm.yoy, seasonalFlag: dm.seasonalFlag, sufficient: dm.sufficient }]));
    sql.push(...insertSql(t.judgments, r.history.map((h) => ({ genrankKey: key, asOfWeek: h.asOfWeek, verdict: h.verdict, holdReason: h.holdReasons.join(" / ") || null, inputs: h.inputs, computedAt: now }))));
    sql.push(...insertSql(t.openQuestions, r.openQuestions.map((q) => ({ genrankKey: key, asOfWeek: r.asOfWeek, questionSlug: q.slug, questionText: q.text, questionHhi: q.hhi, answers: q.answers }))));
    sql.push(...insertSql(t.citationMix, r.citationMix.map((c) => ({ genrankKey: key, asOfWeek: r.asOfWeek, ...c }))));
  }
  withTempFile("derived.sql", sql.join("\n"), (f) => d1ExecFile(f));
  log(`D1 파생 테이블 갱신: 문장 ${sql.length}개 (기준 주차 ${feed.asOfWeek})`);
}
