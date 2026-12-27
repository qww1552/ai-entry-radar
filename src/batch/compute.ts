/**
 * 원본 캐시(RAW_DIR) → 지표 → 판정 → 계산 결과 파일 (요구사항 7.2-4).
 *
 * 결과: data/derived/feed.json (화면 빌드 입력, git 제외), data/entity_brand_map.csv (공개 검토용).
 * 같은 결과를 `npm run batch -- publish` 가 D1 파생 테이블로 올린다.
 * 결정적 계산: 같은 원본과 같은 설정이면 같은 결과 (부트스트랩 시드 고정).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { loadMapping, loadSubItems } from "@/lib/mapping";
import { toCsv } from "@/lib/csv";
import { FIRST_WEEKLY_WEEK, weeksBetween } from "@/lib/weeks";
import { loadThresholds } from "@/lib/thresholds";
import { loadResolver } from "@/metrics/brands";
import { slotOf, toAnswers, type Answer, type QuestionResultBody, type Slot } from "@/metrics/answers";
import { cmpStr } from "@/metrics/stats";
import { brandPagesOf, buildReport, type CategoryReport } from "@/metrics/report";
import type { Verdict } from "@/metrics/verdict";
import { allCached, type RawRecord } from "./rawCache";

export const DERIVED_FILE = path.resolve("data/derived/feed.json");

export interface EntityBrandRow { entityId: string; entityName: string; brand: string; method: string; answers: number }

export interface Feed {
  asOfWeek: string;
  generatedAt: string;
  reports: CategoryReport[];
  verdictHistory: Record<string, { asOfWeek: string; verdict: Verdict }[]>;
  entityBrands: EntityBrandRow[];
}

const dirOf = (endpoint: string) => endpoint.replace(/^\/+/, "").replace(/[^A-Za-z0-9_\-]+/g, "_").slice(0, 80);

/** 같은 엔드포인트의 200 응답 중 가장 최근에 받은 것 */
function newer(a: RawRecord | undefined, b: RawRecord): RawRecord {
  return !a || b.fetchedAt > a.fetchedAt ? b : a;
}

export async function computeAll(log: (m: string) => void = console.log): Promise<Feed> {
  const th = loadThresholds();
  const mapping = loadMapping();
  const resolver = loadResolver();
  const qDirs = new Set(mapping.map((m) => dirOf(`/categories/${m.genrankKey}/questions`)));

  // 1. 작은 응답: 패널, 측정 상태, 카테고리별 질문 목록, 네이버
  let models: RawRecord | undefined, runs: RawRecord | undefined;
  const questionLists = new Map<string, RawRecord>();
  const naverOf = new Map<string, RawRecord>(), subNaverOf = new Map<string, RawRecord>();
  for await (const { rec } of allCached((src, dir) => src === "naver" || dir === "models" || dir === "runs" || qDirs.has(dir))) {
    if (rec.httpStatus !== 200) continue;
    if (rec.source === "naver") {
      const sub = rec.params.subItemsOf !== undefined;
      const k = String(sub ? rec.params.subItemsOf : rec.params.genrankKey), into = sub ? subNaverOf : naverOf;
      into.set(k, newer(into.get(k), rec));
    }
    else if (rec.endpoint === "/models") models = newer(models, rec);
    else if (rec.endpoint === "/runs") runs = newer(runs, rec);
    else questionLists.set(rec.endpoint, newer(questionLists.get(rec.endpoint), rec));
  }
  if (!models) throw new Error("원본 캐시에 /models 가 없습니다. 먼저 collect 를 실행하세요.");
  const weights = {} as Record<Slot, number>;
  for (const m of (models.body as any).models as { model_id: string; weight: number }[]) {
    const s = slotOf(m.model_id);
    if (s) weights[s] = m.weight;
  }
  const failedWeeks = new Set<string>((((runs?.body as any)?.runs ?? []) as any[]).filter((r) => r.scope === "national" && r.status === "failed").map((r) => r.week_start));

  const questionsOf = new Map<string, Map<string, { text: string; status: string }>>();
  const catsOfQuestion = new Map<string, string[]>();
  for (const m of mapping) {
    const q = questionLists.get(`/categories/${m.genrankKey}/questions`);
    const qs = new Map<string, { text: string; status: string }>((((q?.body as any)?.questions ?? []) as any[]).map((x) => [x.slug, { text: x.text, status: x.status }]));
    questionsOf.set(m.genrankKey, qs);
    for (const slug of qs.keys()) catsOfQuestion.set(slug, [...(catsOfQuestion.get(slug) ?? []), m.genrankKey]);
  }
  const resultDirs = new Set([...catsOfQuestion.keys()].map((slug) => dirOf(`/questions/${encodeURIComponent(slug)}/results`)));

  // 2. 질문 × 주차 결과 → 답변 (파일 하나씩 읽어 메모리를 아낀다)
  const answersOf = new Map<string, Answer[]>(mapping.map((m) => [m.genrankKey, []]));
  const versionOf = new Map<string, string>();
  const entitySeen = new Map<string, EntityBrandRow>();
  const seenQW = new Set<string>();
  let nResults = 0;
  for await (const { rec } of allCached((src, dir) => src === "genrank" && resultDirs.has(dir))) {
    if (rec.httpStatus !== 200) continue;
    const body = rec.body as QuestionResultBody;
    const qw = `${body.question.slug}@${body.week_start}`;
    if (seenQW.has(qw)) continue;
    seenQW.add(qw);
    nResults++;
    versionOf.set(body.week_start, body.methodology_version);
    const answers = toAnswers(body, weights, resolver);
    for (const a of answers) for (const e of a.entities) {
      const cur = entitySeen.get(e.id) ?? { entityId: e.id, entityName: e.name, brand: e.brand, method: e.method, answers: 0 };
      cur.answers++;
      entitySeen.set(e.id, cur);
    }
    for (const key of catsOfQuestion.get(body.question.slug) ?? []) answersOf.get(key)!.push(...answers);
  }
  const targetWeek = [...versionOf.keys()].filter((w) => w >= FIRST_WEEKLY_WEEK).sort().at(-1);
  if (!targetWeek) throw new Error("질문 결과가 없습니다");
  const weeks = weeksBetween(FIRST_WEEKLY_WEEK, targetWeek);
  log(`계산: 질문×주차 ${nResults}건, 주차 ${weeks[0]} ~ ${targetWeek}`);

  // 3. 카테고리별 보고서
  const reports: CategoryReport[] = [];
  const subItems = loadSubItems();
  const naverInput = (r: RawRecord | undefined) => (r ? { endpoint: r.endpoint, params: r.params, body: r.body, requestGroupId: r.requestGroupId ?? null } : null);
  for (const m of mapping) {
    const rep = buildReport({
      mapping: m, weeks, versionOf, answers: answersOf.get(m.genrankKey)!, questions: questionsOf.get(m.genrankKey)!,
      naver: naverInput(naverOf.get(m.genrankKey)), subNaver: naverInput(subNaverOf.get(m.genrankKey)), subItems: subItems.filter((s) => s.genrankKey === m.genrankKey),
      failedWeeks,
    }, th);
    reports.push(rep);
    log(`  ${m.genrankKey}: ${rep.verdict}${rep.holdReasons.length ? ` (${rep.holdReasons[0]})` : ""} · 실효 브랜드 ${rep.level.weighted.eff?.toFixed(1) ?? "-"} [${rep.level.weighted.ci?.map((v) => v.toFixed(1)).join("~") ?? "-"}] · 수요 ${rep.demand.metrics.growth8w === null ? "-" : (rep.demand.metrics.growth8w * 100).toFixed(0) + "%"}`);
  }

  // 화면에 나오는 브랜드만 원본 GenRank 페이지를 붙인다
  const pages = brandPagesOf(answersOf.values());
  for (const r of reports) {
    const shown = [...r.topBrands, ...r.matrix.rows, ...r.newEntrants].map((b) => b.brand).concat(r.openQuestions.flatMap((q) => q.topBrand ?? []), r.subItems.flatMap((s) => [s.topBrand ?? [], (s.gaps?.brands ?? []).map((b) => b.brand)].flat()));
    r.brandPages = Object.fromEntries([...new Set(shown)].flatMap((b) => (pages.has(b) ? [[b, pages.get(b)!]] : [])));
  }

  const verdictHistory: Feed["verdictHistory"] = {};
  for (const r of reports) verdictHistory[r.key] = r.history.map((h) => ({ asOfWeek: h.asOfWeek, verdict: h.verdict }));
  const entityBrands = [...entitySeen.values()].sort((a, b) => cmpStr(a.brand, b.brand) || b.answers - a.answers || cmpStr(a.entityName, b.entityName));
  const feed: Feed = { asOfWeek: targetWeek, generatedAt: new Date().toISOString(), reports, verdictHistory, entityBrands };

  mkdirSync(path.dirname(DERIVED_FILE), { recursive: true });
  writeFileSync(DERIVED_FILE, JSON.stringify(feed));
  writeFileSync("data/entity_brand_map.csv", toCsv(entityBrands.map((r) => ({ entity_name: r.entityName, brand: r.brand, method: r.method, answers: r.answers })), ["entity_name", "brand", "method", "answers"]));
  log(`계산 결과 저장: ${path.relative(process.cwd(), DERIVED_FILE)} (기준 주차 ${targetWeek})`);
  return feed;
}
