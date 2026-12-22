/**
 * 판정 (요구사항 5.3, 5.4). 기본값은 "판정 보류"다. 조건을 모두 통과해야 2×2 판정을 내린다.
 *
 * AI 축 (이 서비스의 자체 계산):
 *   1차: 최근 4주 실효 브랜드 수의 95% 신뢰구간
 *        - 하한 ≥ 임계값 → 분산 (AI 답변 구도가 여러 브랜드로 퍼져 있음)
 *        - 상한 <  임계값 → 집중 (소수 브랜드에 모여 있음)
 *        - 구간이 임계값에 걸침 → 2차로
 *   2차: HHI 추세 기울기의 신뢰구간이 0을 포함하지 않을 때만 방향을 쓴다 (+ 집중 진행, − 집중 완화)
 *   둘 다 아니면 판정 보류 (AI 구도 불명확)
 * 수요 축: 최근 8주 평균 / 직전 8주 평균 − 1 > 임계값 이면 "수요 증가".
 *        단, 작년 같은 시기에도 그만큼 올랐다면(seasonalOnly) 계절 요인으로 보고 증가로 치지 않는다.
 */
import type { DemandMetrics } from "./demand";
import type { Trend } from "./aiMetrics";

export type Verdict = "open" | "closing" | "cooling" | "locked" | "hold";
export type AiState = "dispersed" | "concentrated" | "unclear";

export interface Thresholds {
  demandGrowthMin: number;
  effBrandsOpenMin: number;
  minAnswersPerWeek: number;
  minTrendWeeks: number;
}

export interface VerdictInput {
  answersThisWeek: number;
  levelWeeks: number;
  level: { eff: number | null; ci: [number, number] | null };
  trend: Trend;
  demand: DemandMetrics | null;
  matchQuality: "exact" | "partial" | "proxy";
  runFailed: boolean;
  majorVersionBreak: boolean;
}

export interface VerdictResult {
  verdict: Verdict;
  aiState: AiState;
  aiBasis: "level" | "trend" | null;
  trendSignificant: "up" | "down" | null;
  demandUp: boolean | null;
  holdReasons: string[];
}

export function trendDirection(t: Trend): "up" | "down" | null {
  if (t.slope === null || t.ciLow === null || t.ciHigh === null) return null;
  if (t.ciLow > 0) return "up";
  if (t.ciHigh < 0) return "down";
  return null;
}

export function decide(input: VerdictInput, th: Thresholds): VerdictResult {
  const reasons: string[] = [];
  if (input.runFailed) reasons.push("GenRank 측정이 이 주에 실패했습니다");
  if (input.answersThisWeek < th.minAnswersPerWeek) reasons.push(`이번 주 AI 답변이 ${input.answersThisWeek}건으로 최소 표본 ${th.minAnswersPerWeek}건보다 적습니다`);
  if (input.levelWeeks < 4) reasons.push(`측정된 주가 ${input.levelWeeks}주로 4주보다 적습니다`);
  if (input.majorVersionBreak) reasons.push("계산 구간 안에 GenRank 방법론 메이저 버전 변경이 있습니다");

  // AI 축
  const trendDir = input.trend.nWeeks >= th.minTrendWeeks ? trendDirection(input.trend) : null;
  let aiState: AiState = "unclear";
  let aiBasis: VerdictResult["aiBasis"] = null;
  const ci = input.level.ci;
  if (ci && ci[0] >= th.effBrandsOpenMin) { aiState = "dispersed"; aiBasis = "level"; }
  else if (ci && ci[1] < th.effBrandsOpenMin) { aiState = "concentrated"; aiBasis = "level"; }
  else if (trendDir === "up") { aiState = "concentrated"; aiBasis = "trend"; }
  else if (trendDir === "down") { aiState = "dispersed"; aiBasis = "trend"; }
  else reasons.push(`최근 4주 실효 브랜드 수의 신뢰구간이 임계값 ${th.effBrandsOpenMin}에 걸치고, 집중 추세도 뚜렷하지 않습니다`);

  // 수요 축
  let demandUp: boolean | null = null;
  if (!input.demand || !input.demand.sufficient || input.demand.growth8w === null) {
    reasons.push(input.demand?.insufficientReason ?? "수요 데이터가 없습니다");
  } else {
    demandUp = input.demand.growth8w > th.demandGrowthMin && !input.demand.seasonalOnly;
  }

  if (reasons.length > 0 || aiState === "unclear" || demandUp === null) {
    return { verdict: "hold", aiState, aiBasis, trendSignificant: trendDir, demandUp, holdReasons: reasons };
  }
  const verdict: Verdict = demandUp
    ? (aiState === "dispersed" ? "open" : "closing")
    : (aiState === "dispersed" ? "cooling" : "locked");
  return { verdict, aiState, aiBasis, trendSignificant: trendDir, demandUp, holdReasons: [] };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  open: "진입 기회", closing: "강자 선점", cooling: "수요 대기", locked: "진입 장벽", hold: "판정 보류",
};

export const VERDICT_LINE: Record<Verdict, string> = {
  open: "수요가 늘고 있고, AI 답변에 뚜렷한 강자가 없어요.",
  closing: "수요는 늘고 있지만, AI 답변이 소수 브랜드에 몰려 있어요.",
  cooling: "AI 답변에 뚜렷한 강자는 없지만, 수요 증가가 기준에 못 미쳐요.",
  locked: "수요 증가가 기준에 못 미치고, AI 답변도 소수 브랜드에 몰려 있어요.",
  hold: "근거가 기준에 걸쳐 있거나 부족해서 판정을 미뤘어요.",
};
