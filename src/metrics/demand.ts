/**
 * 수요 지표 (요구사항 5.2). 네이버 쇼핑인사이트 상대 지수로 계산한다. 절대 검색량·판매량이 아니다.
 * 모든 값은 같은 요청 안의 주간 값끼리만 비교한다 (요청마다 최댓값 = 100 으로 다시 맞춰지기 때문).
 */
import { olsSlope, mean } from "./stats";

export interface DemandPoint { week: string; ratio: number }

export interface DemandMetrics {
  growth8w: number | null;
  slope8w: number | null;
  yoy: number | null;
  lastYearGrowth8w: number | null;
  seasonalFlag: boolean;
  /** 작년 같은 시기의 증가를 빼고 남은 증가율: (1 + 올해) / (1 + 작년) − 1. 작년 값이 없으면 null */
  seasonAdjusted8w: number | null;
  /** 해마다 이맘때 오르는 만큼만 올랐다 → 수요 증가로 치지 않는다 */
  seasonalOnly: boolean;
  /** 최근 16주에 값이 빠진 주가 있거나 평균 지수가 너무 낮으면 false */
  sufficient: boolean;
  insufficientReason: string | null;
  recent8: number | null;
  prev8: number | null;
}

/**
 * 같은 요청의 여러 묶음(cid 또는 키워드)을 주별로 합친다. 네이버는 값이 없는 주를 응답에서 빼므로 0으로 채운다.
 * periods 는 요청 구간의 모든 월요일 (오래된 순).
 */
export function combineGroups(groups: { period: string; ratio: number }[][], periods: string[]): DemandPoint[] {
  const sum = new Map(periods.map((p) => [p, 0]));
  for (const g of groups) for (const d of g) if (sum.has(d.period)) sum.set(d.period, sum.get(d.period)! + d.ratio);
  return periods.map((p) => ({ week: p, ratio: sum.get(p)! }));
}

export function demandMetrics(series: DemandPoint[], opts: { growthThreshold: number }): DemandMetrics {
  const r = series.map((p) => p.ratio);
  const n = r.length;
  const empty: DemandMetrics = { growth8w: null, slope8w: null, yoy: null, lastYearGrowth8w: null, seasonalFlag: false, seasonAdjusted8w: null, seasonalOnly: false, sufficient: false, insufficientReason: "수요 데이터가 16주보다 짧습니다", recent8: null, prev8: null };
  if (n < 16) return empty;
  const last8 = r.slice(n - 8), prev8 = r.slice(n - 16, n - 8);
  const recent = mean(last8), previous = mean(prev8);
  const missing = r.slice(n - 16).filter((v) => v <= 0).length;
  let reason: string | null = null;
  if (missing > 0) reason = `최근 16주 중 ${missing}주에 네이버 지수가 없습니다 (분야 코드 확인 필요)`;
  else if (recent < 1 && previous < 1) reason = "네이버 지수가 너무 낮아 증감을 믿기 어렵습니다";
  const growth8w = previous > 0 ? recent / previous - 1 : null;
  const slope8w = last8.every((v) => v > 0) ? olsSlope(last8.map((_, i) => i), last8.map((v) => Math.log(v))) : null;
  let yoy: number | null = null, lastYearGrowth8w: number | null = null;
  if (n >= 52 + 16) {
    const ly8 = mean(r.slice(n - 52 - 8, n - 52));
    const lyPrev8 = mean(r.slice(n - 52 - 16, n - 52 - 8));
    yoy = ly8 > 0 ? recent / ly8 - 1 : null;
    lastYearGrowth8w = lyPrev8 > 0 ? ly8 / lyPrev8 - 1 : null;
  }
  // 최근 8주 증가가 임계값을 넘는데 작년 같은 시기에도 비슷하게 올랐다면 계절적 증가일 수 있다
  const seasonalFlag = growth8w !== null && growth8w > opts.growthThreshold
    && lastYearGrowth8w !== null && lastYearGrowth8w > opts.growthThreshold;
  // 계절 요인 거르기: 작년에도 기준 넘게 올랐다면, 작년보다 기준만큼 더 올랐을 때만 진짜 증가로 본다.
  // 작년 한 해만으로 추정하므로 올해 증가를 깎는 데만 쓰고, 작년에 내렸다고 올해 증가를 부풀리지는 않는다.
  const seasonAdjusted8w = growth8w !== null && lastYearGrowth8w !== null ? (1 + growth8w) / (1 + lastYearGrowth8w) - 1 : null;
  const seasonalOnly = seasonalFlag && seasonAdjusted8w !== null && seasonAdjusted8w <= opts.growthThreshold;
  return { growth8w, slope8w, yoy, lastYearGrowth8w, seasonalFlag, seasonAdjusted8w, seasonalOnly, sufficient: reason === null, insufficientReason: reason, recent8: recent, prev8: previous };
}
