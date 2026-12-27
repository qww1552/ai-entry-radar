/**
 * 카테고리 하나의 계산 결과 전체 (상세 화면이 그대로 읽는다). 순수 함수: DB·네트워크 없음.
 */
import type { CategoryMap, SubItem } from "@/lib/mapping";
import type { ThresholdConfig } from "@/lib/thresholds";
import { addDays } from "@/lib/weeks";
import { SLOTS, type Answer, type Slot } from "./answers";
import { brandCounts, consensus, hhiTrend, pooledEff, ranked, weeklyMetrics, type Trend, type WeekMetrics } from "./aiMetrics";
import { concentrationRatio, effectiveBrands, hhi } from "./concentration";
import { combineGroups, demandMetrics, type DemandMetrics, type DemandPoint } from "./demand";
import { gapReport, type GapReport } from "./gaps";
import { decide, VERDICT_LABEL, VERDICT_LINE, type Verdict, type VerdictResult } from "./verdict";

export interface CategoryInputs {
  mapping: CategoryMap;
  /** FIRST_WEEKLY_WEEK ~ 기준 주차, 오래된 순 */
  weeks: string[];
  versionOf: Map<string, string>;
  answers: Answer[];
  questions: Map<string, { text: string; status: string }>;
  naver: { endpoint: string; params: any; body: any; requestGroupId: string | null } | null;
  /** 세부 품목(키워드) 수요. 카테고리 수요와 다른 요청이다 */
  subNaver?: CategoryInputs["naver"];
  subItems?: SubItem[];
  failedWeeks: Set<string>;
}

export interface SubItemReport {
  label: string;
  keyword: string;
  metrics: DemandMetrics;
  /** 최근 52주 상대 지수 (같은 카테고리의 품목끼리만 크기를 견줄 수 있다) */
  series: number[];
  /** 이 품목을 묻는 질문의 최근 4주 답변에서 가장 많이 언급된 브랜드 (표본이 작아 판정에는 쓰지 않음) */
  answers: number;
  topBrand: string | null;
  topBrandAnswers: number;
  questionSlugs: string[];
  /** 1위 브랜드가 빠진 답변의 자세한 내용. 예전 계산 결과에는 없다 */
  gaps?: GapReport | null;
}

export interface Level {
  weeks: string[];
  nAnswers: number;
  nMentions: number;
  eff: number | null;
  ci: [number, number] | null;
  hhi: number | null;
  cr3: number | null;
}

export interface HistoryPoint {
  asOfWeek: string;
  verdict: Verdict;
  holdReasons: string[];
  inputs: Record<string, unknown>;
}

export interface CategoryReport {
  key: string;
  name: string;
  matchQuality: CategoryMap["matchQuality"];
  mappingNote: string;
  naverCodes: string[];
  naverKeywords: string[];
  asOfWeek: string;
  verdict: Verdict;
  verdictLabel: string;
  verdictLine: string;
  previousVerdict: Verdict | null;
  decision: VerdictResult;
  holdReasons: string[];
  reasons: string[];
  level: { weighted: Level; unweighted: Level };
  trend: { weighted: Trend; unweighted: Trend };
  weekly: { week: string; methodologyVersion: string | null; weighted: WeekMetrics; unweighted: WeekMetrics }[];
  topBrands: { brand: string; answers: number; share: number; weightedShare: number }[];
  matrix: { slots: { slot: Slot; label: string; answers: number }[]; rows: { brand: string; total: number; cells: Record<string, number> }[] };
  consensus: { value: number | null; top: string | null; agreeing: string[]; withData: string[] };
  openQuestions: { slug: string; text: string; status: string; answers: number; eff: number | null; hhi: number; topBrand: string | null; topShare: number }[];
  subItems: SubItemReport[];
  citationMix: { type: string; count: number; share: number }[];
  newEntrants: { brand: string; firstWeek: string; answers4w: number; citationTypes: { type: string; count: number }[] }[];
  demand: {
    endpoint: string | null;
    requestGroupId: string | null;
    groups: { code: string; label: string; points: DemandPoint[]; excluded: boolean }[];
    series: DemandPoint[];
    metrics: DemandMetrics;
    lastWeek: string | null;
  };
  /** 브랜드 → 원본 GenRank 페이지. 브랜드 이름의 페이지가 없으면 가장 많이 언급된 제품 페이지 */
  brandPages?: Record<string, { slug: string; name: string }>;
  brandSlotCounts: { weekStart: string; brand: string; slot: string; mentions: number; answers: number }[];
  history: HistoryPoint[];
  thresholds: ThresholdConfig;
}

const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`;

/**
 * 브랜드마다 연결할 GenRank 엔티티 하나. 브랜드 이름인 엔티티 → 여러 카테고리에 나온 엔티티 → 언급이 많은 엔티티 순.
 * (별칭에는 "맥북" 같은 제품군 이름도 있어, 여러 카테고리에 걸쳐 나온 쪽을 회사 페이지로 본다)
 */
export function brandPagesOf(answersByCategory: Iterable<Answer[]>): Map<string, { slug: string; name: string }> {
  const seen = new Map<string, { brand: string; slug: string; name: string; isBrand: boolean; cats: number; n: number }>();
  for (const answers of answersByCategory) {
    const here = new Set<string>();
    for (const a of answers) for (const e of a.entities) {
      if (!e.slug || !e.brand) continue;
      const cur = seen.get(e.id) ?? { brand: e.brand, slug: e.slug, name: e.name, isBrand: !!e.isBrand, cats: 0, n: 0 };
      cur.n++;
      if (!here.has(e.id)) { here.add(e.id); cur.cats++; }
      seen.set(e.id, cur);
    }
  }
  const out = new Map<string, { slug: string; name: string }>();
  for (const e of [...seen.values()].sort((a, b) => Number(b.isBrand) - Number(a.isBrand) || Number(b.name === b.brand) - Number(a.name === a.brand) || b.cats - a.cats || b.n - a.n || (a.slug < b.slug ? -1 : 1)))
    if (!out.has(e.brand)) out.set(e.brand, { slug: e.slug, name: e.name });
  return out;
}

function byWeekMap(answers: Answer[]): Map<string, Answer[]> {
  const m = new Map<string, Answer[]>();
  for (const a of answers) m.set(a.week, [...(m.get(a.week) ?? []), a]);
  return m;
}

function levelOf(byWeek: Map<string, Answer[]>, weeks: string[], weighted: boolean, th: ThresholdConfig, seedKey: string): Level {
  const strata = weeks.map((w) => byWeek.get(w) ?? []).filter((s) => s.length > 0);
  const all = strata.flat();
  const counts = brandCounts(all, weighted);
  const p = pooledEff(strata, weighted, { iterations: th.bootstrapIterations, seed: th.bootstrapSeed, ciLevel: th.ciLevel }, seedKey);
  return {
    weeks, nAnswers: all.length, nMentions: all.reduce((a, x) => a + x.brands.length, 0),
    eff: p.eff, ci: p.ci, hhi: hhi(counts), cr3: concentrationRatio(counts, 3),
  };
}

/** 네이버 원본 → 묶음별 주간 값과 합계. asOfMonday 이후 주는 자른다. */
export function parseNaver(naver: CategoryInputs["naver"], asOfMonday?: string) {
  if (!naver) return { groups: [] as { code: string; label: string; points: DemandPoint[]; excluded: boolean }[], series: [] as DemandPoint[], lastWeek: null as string | null };
  const start: string = naver.params.startDate;
  const endMonday = addDays(naver.params.endDate, -6);
  const last = asOfMonday && asOfMonday < endMonday ? asOfMonday : endMonday;
  const periods: string[] = [];
  for (let p = start; p <= last; p = addDays(p, 7)) periods.push(p);
  const groups = ((naver.body.results ?? []) as any[]).map((r) => {
    const code = Array.isArray(r.category) ? String(r.category[0]) : `kw:${(r.keyword ?? [r.title])[0]}`;
    const data = (r.data as { period: string; ratio: number }[]).filter((d) => d.period <= last);
    return { code, label: r.title as string, raw: data };
  });
  // 최근 52주 중 값이 있는 주가 90% 미만인 묶음은 클릭이 너무 적거나 코드가 잘못된 것으로 보고 합계에서 뺀다
  const recent = new Set(periods.slice(-52));
  const covered = (g: { raw: { period: string; ratio: number }[] }) => g.raw.filter((d) => recent.has(d.period) && d.ratio > 0).length / Math.max(1, recent.size);
  const kept = groups.filter((g) => covered(g) >= 0.9);
  const series = combineGroups(kept.map((g) => g.raw), periods);
  return {
    groups: groups.map((g) => ({ code: g.code, label: g.label, points: combineGroups([g.raw], periods), excluded: !kept.includes(g) })),
    series,
    lastWeek: periods.at(-1) ?? null,
  };
}

function evaluate(inp: CategoryInputs, byWeek: Map<string, Answer[]>, asOfIdx: number, th: ThresholdConfig, withDetail: boolean) {
  const asOf = inp.weeks[asOfIdx];
  const measured = inp.weeks.slice(0, asOfIdx + 1).filter((w) => (byWeek.get(w)?.length ?? 0) > 0);
  const levelWeeks = measured.slice(-th.levelWeeks);
  const trendWeeks = measured.slice(-th.trendWindowWeeks);
  const bo = { iterations: th.bootstrapIterations, seed: th.bootstrapSeed, ciLevel: th.ciLevel };
  const key = inp.mapping.genrankKey;
  const levelW = levelOf(byWeek, levelWeeks, true, th, `${key}:${asOf}:w`);
  const trendW = hhiTrend(byWeek, trendWeeks, true, bo, `${key}:${asOf}:w`);
  // 네이버 주(월~일)가 GenRank 기준 주 시작일 전에 끝난 것만 쓴다
  const naver = parseNaver(inp.naver, addDays(asOf, -6));
  const demand = naver.series.length ? demandMetrics(naver.series, { growthThreshold: th.demandGrowthMin }) : null;
  const majorOf = (v: string | undefined) => (v ? Number(v.split(".")[0]) : NaN);
  // GenRank 공지: 4.x → 7.x 는 비교 단절이 아님. 3.x 이하가 섞이면 단절.
  const majorVersionBreak = trendWeeks.some((w) => majorOf(inp.versionOf.get(w)) <= 3);
  const decision = decide({
    answersThisWeek: byWeek.get(asOf)?.length ?? 0,
    levelWeeks: levelWeeks.length,
    level: { eff: levelW.eff, ci: levelW.ci },
    trend: trendW,
    demand,
    matchQuality: inp.mapping.matchQuality,
    runFailed: inp.failedWeeks.has(asOf),
    majorVersionBreak,
  }, th);
  const inputs = {
    answersThisWeek: byWeek.get(asOf)?.length ?? 0, levelWeeks, effBrands: levelW.eff, effCi: levelW.ci,
    trendSlope: trendW.slope, trendCi: [trendW.ciLow, trendW.ciHigh], trendWeeks: trendW.weeks, trendQuestions: trendW.questions,
    growth8w: demand?.growth8w ?? null, yoy: demand?.yoy ?? null, lastYearGrowth8w: demand?.lastYearGrowth8w ?? null, seasonalFlag: demand?.seasonalFlag ?? false, seasonalOnly: demand?.seasonalOnly ?? false,
    aiState: decision.aiState, aiBasis: decision.aiBasis, demandUp: decision.demandUp,
  };
  return { asOf, levelWeeks, trendWeeks, levelW, trendW, naver, demand, decision, inputs, withDetail };
}

export function buildReport(inp: CategoryInputs, th: ThresholdConfig): CategoryReport {
  const m = inp.mapping;
  const byWeek = byWeekMap(inp.answers);
  const weeks = inp.weeks;
  const lastIdx = weeks.length - 1;
  const bo = { iterations: th.bootstrapIterations, seed: th.bootstrapSeed, ciLevel: th.ciLevel };

  // 판정 이력: 4주가 쌓인 주부터
  const history: HistoryPoint[] = [];
  for (let i = 0; i <= lastIdx; i++) {
    const measured = weeks.slice(0, i + 1).filter((w) => (byWeek.get(w)?.length ?? 0) > 0);
    if (measured.length < th.levelWeeks && i !== lastIdx) continue;
    const e = evaluate(inp, byWeek, i, th, false);
    history.push({ asOfWeek: e.asOf, verdict: e.decision.verdict, holdReasons: e.decision.holdReasons, inputs: e.inputs });
  }
  const cur = evaluate(inp, byWeek, lastIdx, th, true);
  const prev = history.length >= 2 ? history[history.length - 2].verdict : null;

  const levelU = levelOf(byWeek, cur.levelWeeks, false, th, `${m.genrankKey}:${cur.asOf}:u`);
  const trendU = hhiTrend(byWeek, cur.trendWeeks, false, bo, `${m.genrankKey}:${cur.asOf}:u`);
  const wW = weeklyMetrics(byWeek, weeks, true, th.topK, th.newEntrantLookbackWeeks, bo, `${m.genrankKey}:w`);
  const wU = weeklyMetrics(byWeek, weeks, false, th.topK, th.newEntrantLookbackWeeks, bo, `${m.genrankKey}:u`);

  // 최근 4주 답변
  const recent = cur.levelWeeks.flatMap((w) => byWeek.get(w) ?? []);
  const cU = brandCounts(recent, false), cW = brandCounts(recent, true);
  const totalW = [...cW.values()].reduce((a, b) => a + b, 0);
  const topBrands = ranked(cU).slice(0, 20).map((r) => ({ brand: r.brand, answers: r.count, share: r.share, weightedShare: totalW ? (cW.get(r.brand) ?? 0) / totalW : 0 }));

  // 서비스별 매트릭스 (최근 4주, 브랜드가 언급된 답변 수)
  const slotAnswers = new Map<Slot, number>();
  for (const a of recent) slotAnswers.set(a.slot, (slotAnswers.get(a.slot) ?? 0) + 1);
  const matrixRows = ranked(cU).slice(0, 15).map((r) => {
    const cells: Record<string, number> = {};
    for (const { slot } of SLOTS) cells[slot] = recent.filter((a) => a.slot === slot && a.brands.includes(r.brand)).length;
    return { brand: r.brand, total: r.count, cells };
  });

  // 열린 질문: 질문별 실효 브랜드 수 (최근 4주)
  const qGroups = new Map<string, Answer[]>();
  for (const a of recent) qGroups.set(a.question, [...(qGroups.get(a.question) ?? []), a]);
  const openQuestions = [...qGroups.entries()].map(([slug, as]) => {
    const c = brandCounts(as, true);
    const top = ranked(c)[0];
    return {
      slug, text: inp.questions.get(slug)?.text ?? slug, status: inp.questions.get(slug)?.status ?? "active",
      answers: as.length, eff: effectiveBrands(c), hhi: hhi(c) ?? 1, topBrand: top?.brand ?? null, topShare: top?.share ?? 0,
    };
  }).sort((a, b) => (b.eff ?? 0) - (a.eff ?? 0));

  // 세부 품목: 네이버 키워드별 증감 + 그 품목을 묻는 질문에서 가장 많이 언급된 브랜드
  const subGroups = parseNaver(inp.subNaver ?? null, addDays(cur.asOf, -6)).groups;
  const subItems = (inp.subItems ?? []).flatMap((s): SubItemReport[] => {
    const g = subGroups.find((x) => x.code.toLowerCase() === `kw:${s.keyword}`.toLowerCase());
    if (!g) return [];
    const dm = demandMetrics(g.points, { growthThreshold: th.demandGrowthMin });
    const as = recent.filter((a) => s.questionSlugs.includes(a.question));
    const top = ranked(brandCounts(as, false))[0];
    return [{ label: s.label, keyword: s.keyword, metrics: g.excluded ? { ...dm, sufficient: false, insufficientReason: "네이버 클릭이 너무 적습니다" } : dm, series: g.points.slice(-52).map((p) => p.ratio), answers: as.length, topBrand: top?.brand ?? null, topBrandAnswers: top?.count ?? 0, questionSlugs: s.questionSlugs, gaps: top ? gapReport(as, top.brand, cur.levelWeeks) : null }];
  }).sort((a, b) => Number(b.metrics.sufficient) - Number(a.metrics.sufficient) || (b.metrics.growth8w ?? -9) - (a.metrics.growth8w ?? -9));

  // 진입 경로: 인용 출처 유형 비중 (최근 4주)
  const ct = new Map<string, number>();
  for (const a of recent) for (const ty of a.citationTypes) ct.set(ty, (ct.get(ty) ?? 0) + 1);
  const ctTotal = [...ct.values()].reduce((a, b) => a + b, 0);
  const citationMix = [...ct.entries()].sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count, share: ctTotal ? count / ctTotal : 0 }));

  // 최근 신규 진입: 기준 4주 전에는 한 번도 언급되지 않았고, 최근 4주에 3개 이상 답변에서 언급된 브랜드
  const firstSeen = new Map<string, string>();
  for (const w of weeks) for (const a of byWeek.get(w) ?? []) for (const b of a.brands) if (!firstSeen.has(b)) firstSeen.set(b, w);
  const firstLevelWeek = cur.levelWeeks[0];
  const hasPrior = weeks.some((w) => w < firstLevelWeek && (byWeek.get(w)?.length ?? 0) > 0);
  const newEntrants = !hasPrior ? [] : [...cU.entries()]
    .filter(([b, n]) => n >= 3 && (firstSeen.get(b) ?? "") >= firstLevelWeek)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([brand, n]) => {
      const types = new Map<string, number>();
      for (const a of recent) if (a.brands.includes(brand)) for (const ty of a.citationTypes) types.set(ty, (types.get(ty) ?? 0) + 1);
      return { brand, firstWeek: firstSeen.get(brand)!, answers4w: n, citationTypes: [...types.entries()].sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count })) };
    });

  // DB 원시 건수: 전체 기간 상위 30개 브랜드의 주차 × 서비스별 언급 답변 수
  const topAll = ranked(brandCounts(inp.answers, false)).slice(0, 30).map((r) => r.brand);
  const brandSlotCounts: CategoryReport["brandSlotCounts"] = [];
  for (const w of weeks) {
    const as = byWeek.get(w) ?? [];
    for (const { slot } of SLOTS) {
      const sa = as.filter((a) => a.slot === slot);
      if (!sa.length) continue;
      for (const b of topAll) {
        const n = sa.filter((a) => a.brands.includes(b)).length;
        if (n) brandSlotCounts.push({ weekStart: w, brand: b, slot, mentions: n, answers: sa.length });
      }
    }
  }

  const cons = consensus(recent);
  const d = cur.decision;
  const reasons = reasonLines(m.genrankName, cur, topBrands, th, cons.withData.length);

  return {
    key: m.genrankKey, name: m.genrankName, matchQuality: m.matchQuality, mappingNote: m.note,
    naverCodes: m.naverCids, naverKeywords: m.naverKeywords,
    asOfWeek: cur.asOf, verdict: d.verdict, verdictLabel: VERDICT_LABEL[d.verdict], verdictLine: VERDICT_LINE[d.verdict],
    previousVerdict: prev, decision: d, holdReasons: d.holdReasons, reasons,
    level: { weighted: cur.levelW, unweighted: levelU },
    trend: { weighted: cur.trendW, unweighted: trendU },
    weekly: weeks.map((w, i) => ({ week: w, methodologyVersion: inp.versionOf.get(w) ?? null, weighted: wW[i], unweighted: wU[i] })),
    topBrands,
    matrix: { slots: SLOTS.map((s) => ({ ...s, answers: slotAnswers.get(s.slot) ?? 0 })), rows: matrixRows },
    consensus: cons,
    openQuestions, subItems, citationMix, newEntrants,
    demand: {
      endpoint: inp.naver?.endpoint ?? null, requestGroupId: inp.naver?.requestGroupId ?? null,
      groups: cur.naver.groups, series: cur.naver.series,
      metrics: cur.demand ?? demandMetrics([], { growthThreshold: th.demandGrowthMin }), lastWeek: cur.naver.lastWeek,
    },
    brandSlotCounts, history, thresholds: th,
  };
}

function reasonLines(name: string, cur: ReturnType<typeof evaluate>, top: CategoryReport["topBrands"], th: ThresholdConfig, nSlots: number): string[] {
  const lines: string[] = [];
  const dm = cur.demand;
  if (dm && dm.growth8w !== null && dm.sufficient) {
    const dir = dm.growth8w > th.demandGrowthMin ? "증가세" : dm.growth8w < -th.demandGrowthMin ? "감소세" : "보합세";
    lines.push(`네이버에서 '${name}' 관련 쇼핑 클릭이 최근 8주간 ${dir}입니다 (직전 8주 대비 ${dm.growth8w >= 0 ? "+" : ""}${pct(dm.growth8w, 1)}, 상대 지수 기준)${dm.seasonalOnly ? `. 작년 같은 시기에도 ${pct(dm.lastYearGrowth8w!)} 올라 계절 요인으로 보고 수요 증가로 치지 않았습니다` : dm.seasonalFlag ? `. 작년 같은 시기(+${pct(dm.lastYearGrowth8w!)})보다 더 크게 올랐습니다` : ""}.`);
  } else {
    lines.push(`네이버 수요: ${dm?.insufficientReason ?? "데이터 없음"}.`);
  }
  if (top.length >= 2) {
    lines.push(`최근 4주 AI ${nSlots}곳은 이 카테고리 답변에서 주로 ${top[0].brand}, ${top[1].brand}를 언급했습니다 (브랜드 언급의 ${pct(top[0].share + top[1].share)}).`);
  } else {
    lines.push("최근 4주 AI 답변에서 언급된 브랜드가 충분하지 않습니다.");
  }
  const l = cur.levelW;
  if (l.eff !== null && l.ci) {
    const state = cur.decision.aiState === "dispersed" ? "여러 브랜드로 퍼져 있습니다" : cur.decision.aiState === "concentrated" ? "소수 브랜드에 모여 있습니다" : "임계값에 걸쳐 있어 판단하지 않았습니다";
    const tr = cur.decision.trendSignificant === "up" ? " 집중도는 최근 높아지는 중입니다." : cur.decision.trendSignificant === "down" ? " 집중도는 최근 낮아지는 중입니다." : " 주간 집중도 추세는 통계적으로 뚜렷하지 않습니다.";
    lines.push(`AI가 고루 언급한 브랜드 수(실효 브랜드 수)는 ${l.eff.toFixed(1)}개 (95% 구간 ${l.ci[0].toFixed(1)}~${l.ci[1].toFixed(1)}, 기준 ${th.effBrandsOpenMin}개)로 ${state}.${tr}`);
  }
  return lines;
}
