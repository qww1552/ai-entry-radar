/**
 * 카테고리 × 주차 AI 노출 지표 (요구사항 5.1). 이 서비스가 GenRank 데이터로 계산한 값이다.
 */
import type { Answer, Slot } from "./answers";
import { SLOTS } from "./answers";
import { concentrationRatio, effectiveBrands, hhi } from "./concentration";
import { cmpStr, hashSeed, olsSlope, percentileCi, resampleStrata, rng } from "./stats";

export interface BootstrapOpts { iterations: number; seed: number; ciLevel: number }

/** 브랜드별 언급 수. weighted 면 답변마다 서비스 가중치를 곱한다. */
export function brandCounts(answers: readonly Answer[], weighted: boolean): Map<string, number> {
  const m = new Map<string, number>();
  for (const a of answers) {
    const w = weighted ? a.weight : 1;
    for (const b of a.brands) m.set(b, (m.get(b) ?? 0) + w);
  }
  return m;
}

export function ranked(counts: Map<string, number>): { brand: string; count: number; share: number }[] {
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
    .map(([brand, count]) => ({ brand, count, share: total ? count / total : 0 }));
}

export function topK(counts: Map<string, number>, k: number): string[] {
  return ranked(counts).slice(0, k).map((r) => r.brand);
}

export interface WeekMetrics {
  week: string;
  nAnswers: number;
  nMentions: number;
  hhi: number | null;
  effBrands: number | null;
  effCi: [number, number] | null;
  cr3: number | null;
  newEntrantRate: number | null;
  rankMobility: number | null;
  consensus: number | null;
}

/** 이번 주 상위 K 중 직전 lookback 주 상위 K에 한 번도 없던 브랜드 비율 */
export function newEntrantRate(byWeek: Map<string, Answer[]>, weeks: string[], i: number, k: number, lookback: number, weighted: boolean): number | null {
  if (i < lookback) return null;
  const now = topK(brandCounts(byWeek.get(weeks[i]) ?? [], weighted), k);
  if (now.length === 0) return null;
  const prev = new Set<string>();
  for (let j = i - lookback; j < i; j++) for (const b of topK(brandCounts(byWeek.get(weeks[j]) ?? [], weighted), k)) prev.add(b);
  return now.filter((b) => !prev.has(b)).length / k;
}

/** 이번 주 상위 K 브랜드의 직전 주 대비 순위 변동 절댓값 평균. 직전 주에 없던 브랜드는 (직전 주 브랜드 수 + 1)위로 본다. */
export function rankMobility(prevCounts: Map<string, number>, nowCounts: Map<string, number>, k: number): number | null {
  const now = ranked(nowCounts).slice(0, k);
  const prev = ranked(prevCounts);
  if (now.length === 0 || prev.length === 0) return null;
  const prevRank = new Map(prev.map((r, idx) => [r.brand, idx + 1]));
  const diffs = now.map((r, idx) => Math.abs((prevRank.get(r.brand) ?? prev.length + 1) - (idx + 1)));
  return diffs.reduce((a, b) => a + b, 0) / diffs.length;
}

/** AI 간 합의도: 전체 1위 브랜드를 자기 답변에서도 가장 많이 언급한 서비스 수 / 데이터가 있는 서비스 수 */
export function consensus(answers: readonly Answer[]): { value: number | null; top: string | null; agreeing: Slot[]; withData: Slot[] } {
  const overall = topK(brandCounts(answers, false), 1)[0] ?? null;
  if (!overall) return { value: null, top: null, agreeing: [], withData: [] };
  const agreeing: Slot[] = [], withData: Slot[] = [];
  for (const { slot } of SLOTS) {
    const own = brandCounts(answers.filter((a) => a.slot === slot), false);
    if (own.size === 0) continue;
    withData.push(slot);
    const max = Math.max(...own.values());
    if ((own.get(overall) ?? 0) === max) agreeing.push(slot);
  }
  return { value: withData.length ? agreeing.length / withData.length : null, top: overall, agreeing, withData };
}

/** 여러 주의 답변을 합친 실효 브랜드 수와 주차 층화 부트스트랩 CI */
export function pooledEff(strata: Answer[][], weighted: boolean, bo: BootstrapOpts, seedKey: string): { eff: number | null; hhi: number | null; ci: [number, number] | null } {
  const all = strata.flat();
  const counts = brandCounts(all, weighted);
  const eff = effectiveBrands(counts);
  if (eff === null) return { eff: null, hhi: null, ci: null };
  const rand = rng(hashSeed(bo.seed, seedKey));
  const samples: number[] = [];
  for (let b = 0; b < bo.iterations; b++) {
    const e = effectiveBrands(brandCounts(resampleStrata(strata, rand).flat(), weighted));
    if (e !== null) samples.push(e);
  }
  return { eff, hhi: hhi(counts), ci: basicCi(eff, samples, bo.ciLevel) };
}

/**
 * 기본(역백분위) 부트스트랩 구간 [2θ − q_hi, 2θ − q_lo].
 * 답변을 복원추출하면 같은 답변이 중복돼 브랜드 다양성이 체계적으로 줄어든다 (실효 브랜드 수가 낮게 나옴).
 * 단순 백분위 구간은 그 편향을 그대로 물려받으므로, 편향을 1차 보정하는 기본 구간을 쓴다.
 */
export function basicCi(theta: number, samples: number[], level: number): [number, number] {
  const [lo, hi] = percentileCi(samples, level);
  return [Math.max(0, 2 * theta - hi), 2 * theta - lo];
}

export interface Trend { slope: number | null; ciLow: number | null; ciHigh: number | null; nWeeks: number; questions: number; weeks: string[] }

/**
 * 집중 추세: 주별 HHI 의 선형 회귀 기울기(주당) + 부트스트랩 CI.
 * 질문 구성이 바뀐 주가 추세로 보이지 않도록, 구간의 모든 주에 측정된 질문만 쓴다 (균형 패널).
 */
export function hhiTrend(byWeek: Map<string, Answer[]>, weeks: string[], weighted: boolean, bo: BootstrapOpts, seedKey: string): Trend {
  const qSets = weeks.map((w) => new Set((byWeek.get(w) ?? []).map((a) => a.question)));
  const common = qSets.length ? [...qSets[0]].filter((q) => qSets.every((s) => s.has(q))) : [];
  const keep = new Set(common);
  const strata = weeks.map((w) => (byWeek.get(w) ?? []).filter((a) => keep.has(a.question)));
  const xs = weeks.map((_, i) => i);
  const series = (st: Answer[][]) => st.map((s) => hhi(brandCounts(s, weighted)));
  const base = series(strata);
  if (weeks.length < 2 || base.some((v) => v === null)) return { slope: null, ciLow: null, ciHigh: null, nWeeks: weeks.length, questions: common.length, weeks };
  const slope = olsSlope(xs, base as number[]);
  const rand = rng(hashSeed(bo.seed, `trend:${seedKey}`));
  const samples: number[] = [];
  for (let b = 0; b < bo.iterations; b++) {
    const s = series(resampleStrata(strata, rand));
    if (s.some((v) => v === null)) continue;
    const sl = olsSlope(xs, s as number[]);
    if (sl !== null) samples.push(sl);
  }
  const [lo, hi] = percentileCi(samples, bo.ciLevel);
  return { slope, ciLow: lo, ciHigh: hi, nWeeks: weeks.length, questions: common.length, weeks };
}

export function weeklyMetrics(byWeek: Map<string, Answer[]>, weeks: string[], weighted: boolean, k: number, lookback: number, bo: BootstrapOpts, seedKey: string): WeekMetrics[] {
  return weeks.map((week, i) => {
    const answers = byWeek.get(week) ?? [];
    const counts = brandCounts(answers, weighted);
    const pooled = answers.length ? pooledEff([answers], weighted, { ...bo, iterations: Math.min(bo.iterations, 500) }, `${seedKey}:${week}`) : null;
    return {
      week,
      nAnswers: answers.length,
      nMentions: answers.reduce((a, x) => a + x.brands.length, 0),
      hhi: hhi(counts),
      effBrands: effectiveBrands(counts),
      effCi: pooled?.ci ?? null,
      cr3: concentrationRatio(counts, 3),
      newEntrantRate: newEntrantRate(byWeek, weeks, i, k, lookback, weighted),
      rankMobility: i > 0 ? rankMobility(brandCounts(byWeek.get(weeks[i - 1]) ?? [], weighted), counts, k) : null,
      consensus: consensus(answers).value,
    };
  });
}
