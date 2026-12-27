/**
 * 품목 하나의 AI 답변에서 1위 브랜드가 빠진 답변을 찾고, 그 답변이 대신 언급한 브랜드와 인용한 사이트를 센다.
 * 답변마다 브랜드와 사이트를 한 번씩만 센다. 판정에는 쓰지 않는다.
 */
import { SLOTS, type Answer, type Slot } from "./answers";
import { cmpStr } from "./stats";

export interface SourceCount { domain: string; type: string; answers: number }
export interface GapReport {
  weeks: string[];
  /** AI 서비스별, 주차별 [1위 브랜드가 나온 답변, 전체 답변]. weeks 와 같은 순서 */
  grid: { slot: Slot; cells: [number, number][] }[];
  /** 1위 브랜드가 빠진 답변, 최근 주부터 */
  missing: { week: string; slot: Slot; question: string; brands: string[] }[];
  /** 빠진 답변이 대신 언급한 브랜드 */
  brands: { brand: string; answers: number }[];
  /** 빠진 답변이 인용한 사이트 */
  sources: SourceCount[];
}

/**
 * 이름의 첫 단어로 묶은 브랜드(first_token) 가운데 브랜드가 아닌 말과 모델 번호. 대신 나온 브랜드 목록에서만 뺀다.
 */
const NOT_BRAND = new Set(["무선", "대용량", "그라인더", "닥터", "디", "미니", "맛있는", "핏", "나무"]);
const isNoise = (brand: string) => NOT_BRAND.has(brand) || brand.length < 2 || /^(?=.*\d)[A-Z0-9\-]{3,}$/.test(brand);

/** GenRank.com 은 측정하는 쪽이라 노릴 출처가 아니다 */
const SKIP = new Set(["genrank.com"]);

const namedBrands = (a: Answer) => a.brands.filter((b) => !(isNoise(b) && a.entities.some((e) => e.brand === b && e.method === "first_token")));

export function gapReport(answers: Answer[], brand: string, weeks: string[]): GapReport {
  const order = new Map(SLOTS.map((s, i) => [s.slot, i]));
  const missing = answers.filter((a) => !a.brands.includes(brand))
    .sort((a, b) => cmpStr(b.week, a.week) || order.get(a.slot)! - order.get(b.slot)! || cmpStr(a.question, b.question));
  const brands = new Map<string, number>(), sources = new Map<string, SourceCount>();
  for (const a of missing) {
    for (const b of namedBrands(a)) brands.set(b, (brands.get(b) ?? 0) + 1);
    for (const { domain, type } of a.sources) {
      if (SKIP.has(domain)) continue;
      const cur = sources.get(domain) ?? { domain, type, answers: 0 };
      cur.answers++;
      sources.set(domain, cur);
    }
  }
  return {
    weeks,
    grid: SLOTS.map(({ slot }) => ({ slot, cells: weeks.map((w): [number, number] => {
      const here = answers.filter((a) => a.slot === slot && a.week === w);
      return [here.filter((a) => a.brands.includes(brand)).length, here.length];
    }) })),
    missing: missing.map((a) => ({ week: a.week, slot: a.slot, question: a.question, brands: namedBrands(a) })),
    brands: [...brands].map(([b, n]) => ({ brand: b, answers: n })).sort((a, b) => b.answers - a.answers || cmpStr(a.brand, b.brand)).slice(0, 8),
    sources: [...sources.values()].sort((a, b) => b.answers - a.answers || cmpStr(a.domain, b.domain)).slice(0, 20),
  };
}
