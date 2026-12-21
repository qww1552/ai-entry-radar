/**
 * DB 원본(raw_responses) → 지표 → 판정 → 파생 테이블 (요구사항 7.2-4).
 * 결정적 계산: 같은 원본과 같은 설정이면 같은 결과 (부트스트랩 시드 고정).
 */
import { writeFileSync } from "node:fs";
import { sql as dsql } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as t from "@/db/schema";
import { loadMapping, type CategoryMap } from "@/lib/mapping";
import { toCsv } from "@/lib/csv";
import { addDays, FIRST_WEEKLY_WEEK, weeksBetween } from "@/lib/weeks";
import { loadThresholds } from "@/lib/thresholds";
import { loadResolver } from "@/metrics/brands";
import { slotOf, toAnswers, type Answer, type QuestionResultBody, type Slot } from "@/metrics/answers";
import { buildReport, type CategoryInputs, type CategoryReport } from "@/metrics/report";

interface RawRow { endpoint: string; params: any; body: any; fetched_at: Date; http_status: number; request_group_id: string | null }

export async function computeAll(log: (m: string) => void = console.log) {
  const th = loadThresholds();
  const mapping = loadMapping();
  const resolver = loadResolver();
  const { db, sql, close } = getDb();
  try {
    const latest = async (endpoint: string): Promise<RawRow | undefined> =>
      (await sql<RawRow[]>`select endpoint, params, body, fetched_at, http_status, request_group_id from raw_responses
        where source = 'genrank' and endpoint = ${endpoint} and http_status = 200 order by fetched_at desc limit 1`)[0];

    // 패널 가중치 (현재 6곳, 서비스 자리별)
    const models = await latest("/models");
    if (!models) throw new Error("raw_responses 에 /models 가 없습니다. 먼저 collect → sync 를 실행하세요.");
    const weights = {} as Record<Slot, number>;
    for (const m of models.body.models as { model_id: string; weight: number }[]) {
      const s = slotOf(m.model_id);
      if (s) weights[s] = m.weight;
    }
    const runs = (await sql<RawRow[]>`select body from raw_responses where source='genrank' and endpoint='/runs' and http_status=200 order by fetched_at desc limit 1`)[0];
    const failedWeeks = new Set<string>(((runs?.body.runs ?? []) as any[]).filter((r) => r.scope === "national" && r.status === "failed").map((r) => r.week_start));

    // 카테고리별 질문 목록 (은퇴 질문 포함)
    const questionsOf = new Map<string, Map<string, { text: string; status: string }>>();
    for (const m of mapping) {
      const q = await latest(`/categories/${m.genrankKey}/questions`);
      questionsOf.set(m.genrankKey, new Map(((q?.body.questions ?? []) as any[]).map((x) => [x.slug, { text: x.text, status: x.status }])));
    }
    const catsOfQuestion = new Map<string, string[]>();
    for (const [key, qs] of questionsOf) for (const slug of qs.keys()) catsOfQuestion.set(slug, [...(catsOfQuestion.get(slug) ?? []), key]);

    // 질문 결과 → 답변 (커서로 읽어 메모리를 아낀다)
    const answersOf = new Map<string, Answer[]>(mapping.map((m) => [m.genrankKey, []]));
    const versionOf = new Map<string, string>();
    const entitySeen = new Map<string, { entityId: string; entityName: string; brand: string; method: string; mentions: number }>();
    const seenQW = new Set<string>();
    let nResults = 0;
    const cursor = sql<RawRow[]>`select body from raw_responses where source='genrank' and endpoint like '/questions/%/results' and http_status=200 order by fetched_at`.cursor(20);
    for await (const rows of cursor) {
      for (const r of rows) {
        const body = r.body as QuestionResultBody;
        const qw = `${body.question.slug}@${body.week_start}`;
        if (seenQW.has(qw)) continue; // 같은 질문·주차를 두 번 받았으면 처음 것만
        seenQW.add(qw);
        nResults++;
        versionOf.set(body.week_start, body.methodology_version);
        const answers = toAnswers(body, weights, resolver);
        for (const a of answers) for (const e of a.entities) {
          const cur = entitySeen.get(e.id) ?? { entityId: e.id, entityName: e.name, brand: e.brand, method: e.method, mentions: 0 };
          cur.mentions++;
          entitySeen.set(e.id, cur);
        }
        for (const key of catsOfQuestion.get(body.question.slug) ?? []) answersOf.get(key)!.push(...answers);
      }
    }
    const allWeeks = [...versionOf.keys()].filter((w) => w >= FIRST_WEEKLY_WEEK).sort();
    const targetWeek = allWeeks.at(-1);
    if (!targetWeek) throw new Error("질문 결과가 없습니다");
    const weeks = weeksBetween(FIRST_WEEKLY_WEEK, targetWeek);
    log(`계산: 질문×주차 ${nResults}건, 주차 ${weeks[0]} ~ ${targetWeek}`);

    // 네이버 수요 (카테고리별 최신 요청 하나)
    const naverRows = await sql<RawRow[]>`select endpoint, params, body, fetched_at, http_status, request_group_id from raw_responses where source='naver' and http_status=200 order by fetched_at desc`;
    const naverOf = new Map<string, RawRow>();
    for (const r of naverRows) if (!naverOf.has(r.params.genrankKey)) naverOf.set(r.params.genrankKey, r);

    const reports: CategoryReport[] = [];
    for (const m of mapping) {
      const inputs: CategoryInputs = {
        mapping: m, weeks, versionOf, answers: answersOf.get(m.genrankKey)!, questions: questionsOf.get(m.genrankKey)!,
        naver: naverOf.get(m.genrankKey) ? { endpoint: naverOf.get(m.genrankKey)!.endpoint, params: naverOf.get(m.genrankKey)!.params, body: naverOf.get(m.genrankKey)!.body, requestGroupId: naverOf.get(m.genrankKey)!.request_group_id } : null,
        failedWeeks,
      };
      const rep = buildReport(inputs, th);
      reports.push(rep);
      log(`  ${m.genrankKey}: ${rep.verdict}${rep.holdReasons.length ? ` (${rep.holdReasons[0]})` : ""} · 실효 브랜드 ${rep.level.weighted.eff?.toFixed(1) ?? "-"} [${rep.level.weighted.ci?.map((v) => v.toFixed(1)).join("~") ?? "-"}]`);
    }

    await writeDerived(db, sql, reports, mapping, targetWeek);
    await writeEntityBrands(db, [...entitySeen.values()]);
    log(`파생 테이블 저장 완료 (기준 주차 ${targetWeek})`);
    return reports;
  } finally {
    await close();
  }
}

async function writeDerived(db: ReturnType<typeof getDb>["db"], sql: ReturnType<typeof getDb>["sql"], reports: CategoryReport[], mapping: CategoryMap[], targetWeek: string) {
  await db.transaction(async (tx) => {
    for (const m of mapping) {
      await tx.insert(t.categories).values({ genrankKey: m.genrankKey, name: m.genrankName, mapped: true })
        .onConflictDoUpdate({ target: t.categories.genrankKey, set: { name: m.genrankName, mapped: true } });
      await tx.delete(t.categoryMapping).where(dsql`${t.categoryMapping.genrankKey} = ${m.genrankKey}`);
      const codes = m.matchQuality === "proxy" ? [m.naverCids[0]] : m.naverCids;
      for (const cid of codes) {
        await tx.insert(t.categoryMapping).values({ genrankKey: m.genrankKey, naverCid: cid, naverKeywords: m.naverKeywords, matchQuality: m.matchQuality, note: m.note });
      }
    }
    for (const r of reports) {
      const key = r.key;
      for (const table of [t.weeklyAiMetrics, t.weeklyBrandMentions, t.openQuestions, t.citationMix, t.weeklyDemand] as const) {
        await tx.delete(table).where(dsql`genrank_key = ${key}`);
      }
      await tx.delete(t.aiTrend).where(dsql`genrank_key = ${key}`);
      await tx.delete(t.demandMetrics).where(dsql`genrank_key = ${key}`);
      await tx.delete(t.judgments).where(dsql`genrank_key = ${key}`);

      for (const w of r.weekly) {
        for (const weighted of [true, false]) {
          const x = weighted ? w.weighted : w.unweighted;
          await tx.insert(t.weeklyAiMetrics).values({
            genrankKey: key, weekStart: w.week, weighted, hhi: x.hhi, effBrands: x.effBrands, cr3: x.cr3,
            newEntrantRate: x.newEntrantRate, rankMobility: x.rankMobility, consensus: x.consensus,
            nAnswers: x.nAnswers, methodologyVersion: w.methodologyVersion ?? "",
          });
        }
      }
      if (r.brandSlotCounts.length) {
        for (let i = 0; i < r.brandSlotCounts.length; i += 500) await tx.insert(t.weeklyBrandMentions).values(r.brandSlotCounts.slice(i, i + 500).map((b) => ({ genrankKey: key, ...b })));
      }
      for (const weighted of [true, false]) {
        const tr = weighted ? r.trend.weighted : r.trend.unweighted;
        await tx.insert(t.aiTrend).values({ genrankKey: key, asOfWeek: targetWeek, weighted, slope: tr.slope, ciLow: tr.ciLow, ciHigh: tr.ciHigh, nWeeks: tr.nWeeks, bootstrapIterations: r.thresholds.bootstrapIterations, bootstrapSeed: r.thresholds.bootstrapSeed });
      }
      if (r.demand.requestGroupId) {
        for (const g of r.demand.groups) for (const p of g.points) {
          await tx.insert(t.weeklyDemand).values({ genrankKey: key, naverCid: g.code, weekStart: p.week, requestGroupId: r.demand.requestGroupId, ratio: p.ratio });
        }
        const dm = r.demand.metrics;
        await tx.insert(t.demandMetrics).values({ genrankKey: key, asOfWeek: targetWeek, requestGroupId: r.demand.requestGroupId, growth8w: dm.growth8w, slope8w: dm.slope8w, yoy: dm.yoy, seasonalFlag: dm.seasonalFlag, sufficient: dm.sufficient });
      }
      for (const q of r.openQuestions) await tx.insert(t.openQuestions).values({ genrankKey: key, asOfWeek: targetWeek, questionSlug: q.slug, questionText: q.text, questionHhi: q.hhi });
      for (const c of r.citationMix) await tx.insert(t.citationMix).values({ genrankKey: key, weekStart: targetWeek, type: c.type as any, count: c.count, share: c.share });
      for (const h of r.history) {
        const isTarget = h.asOfWeek === targetWeek;
        await tx.insert(t.judgments).values({
          genrankKey: key, asOfWeek: h.asOfWeek, verdict: h.verdict, holdReason: h.holdReasons.join(" / ") || null,
          inputs: h.inputs, report: isTarget ? r : null,
        });
      }
    }
  });
  void sql;
}

async function writeEntityBrands(db: ReturnType<typeof getDb>["db"], rows: { entityId: string; entityName: string; brand: string; method: string; mentions: number }[]) {
  await db.delete(t.entityBrands);
  for (let i = 0; i < rows.length; i += 500) {
    await db.insert(t.entityBrands).values(rows.slice(i, i + 500).map(({ mentions: _m, ...r }) => r));
  }
  // 공개 검토용 파일: 브랜드 롤업 결과 (첫 단어로 묶인 이름은 별칭 파일 보강 대상)
  const sorted = [...rows].sort((a, b) => a.brand.localeCompare(b.brand) || b.mentions - a.mentions || a.entityName.localeCompare(b.entityName));
  writeFileSync("data/entity_brand_map.csv", toCsv(sorted.map((r) => ({ entity_name: r.entityName, brand: r.brand, method: r.method, answers: r.mentions })), ["entity_name", "brand", "method", "answers"]));
}

void addDays;
