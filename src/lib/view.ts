/**
 * 계산 결과를 화면 문장과 순서로 옮긴다. 순수 함수이고, 여기서 새 판정을 만들지 않는다.
 */
import type { CategoryReport, SubItemReport } from "@/metrics/report";
import { VERDICT_LABEL, type Verdict } from "@/metrics/verdict";
import { num, signedPct } from "./format";

export const SITE_NAME = "AI 빈자리";
export const VERDICTS: Verdict[] = ["open", "closing", "cooling", "locked", "hold"];

/** 지도와 제목에 쓰는 짧은 이름. 없으면 정식 이름의 앞부분을 쓴다 */
const SHORT: Record<string, string> = {
  "products-home-vacuums": "청소기", "products-home-air": "공기청정기", "products-electronics-audio": "헤드폰",
  "products-electronics-speakers": "스피커", "products-electronics-computers": "노트북", "products-electronics-peripherals": "키보드·마우스",
  "products-electronics-tvs": "TV", "products-electronics-wearables": "스마트워치", "products-home-coffee-machines": "커피머신",
  "products-home-appliances-small": "소형 주방가전", "products-home-appliances-major": "대형 가전", "products-home-water-purifiers": "정수기",
  "products-beauty-devices": "뷰티 디바이스", "products-beauty-oral": "구강 케어", "products-beauty-suncare": "선케어",
  "products-health-sports-nutrition": "스포츠 영양", "products-health-massage": "마사지기", "products-baby-diapering": "기저귀",
  "products-baby-strollers": "유모차", "products-pets-cat-food": "고양이 사료",
};
export const shortName = (r: Pick<CategoryReport, "key" | "name">) => SHORT[r.key] ?? r.name.split(" 및 ")[0].split(",")[0];

export type GateState = "pass" | "fail" | "unclear";
export const GATE_LABEL: Record<GateState, string> = { pass: "통과", fail: "미달", unclear: "보류" };
export interface Gate { state: GateState; big: string; text: string }

const points = (v: number) => `${(v * 100).toFixed(1)}%p`;

/** 수요 증가율이 기준에 모자란 폭. 계절 요인으로 거른 곳은 작년 증가를 뺀 값으로 잰다. 모르면 null */
export function demandGap(r: CategoryReport): number | null {
  const dm = r.demand.metrics, min = r.thresholds.demandGrowthMin;
  if (r.decision.demandUp === null || dm.growth8w === null) return null;
  if (r.decision.demandUp) return 0;
  return Math.max(0, min - (dm.seasonalOnly ? dm.seasonAdjusted8w! : dm.growth8w));
}

export function demandGate(r: CategoryReport): Gate {
  const dm = r.demand.metrics, min = signedPct(r.thresholds.demandGrowthMin), gap = demandGap(r);
  if (gap === null) return { state: "unclear", big: "데이터 부족", text: dm.insufficientReason ?? "수요 데이터가 없어요." };
  const big = signedPct(dm.growth8w, 1);
  if (dm.seasonalOnly) return { state: "fail", big, text: `작년 이맘때도 ${signedPct(dm.lastYearGrowth8w, 1)} 올랐어요. 계절 요인으로 보고 증가로 치지 않아요.` };
  if (gap === 0) return { state: r.decision.demandUp ? "pass" : "fail", big, text: `최근 8주 쇼핑 클릭이 기준 ${min}를 ${r.decision.demandUp ? "넘었어요" : "넘지 못했어요"}.` };
  return { state: "fail", big, text: `최근 8주 쇼핑 클릭이 기준 ${min}에 ${points(gap)} 모자라요.` };
}

export function brandGate(r: CategoryReport): Gate {
  const { eff, ci } = r.level.weighted, th = r.thresholds.effBrandsOpenMin, { aiState, aiBasis } = r.decision;
  if (eff === null || !ci) return { state: "unclear", big: "데이터 부족", text: "AI 답변이 충분히 모이지 않았어요." };
  const big = `약 ${Math.round(eff)}개`, range = `95% 구간 ${num(ci[0])}~${num(ci[1])}개`;
  if (aiState === "unclear") return { state: "unclear", big, text: `${range}가 기준 ${th}개에 걸쳐 있어요.` };
  if (aiBasis === "trend") return aiState === "dispersed"
    ? { state: "pass", big, text: `${range}는 기준 ${th}개에 걸치지만, 여러 브랜드로 퍼지는 추세가 뚜렷해요.` }
    : { state: "fail", big, text: `${range}는 기준 ${th}개에 걸치지만, 소수 브랜드로 몰리는 추세가 뚜렷해요.` };
  return aiState === "dispersed"
    ? { state: "pass", big, text: `${range}로, 기준 ${th}개보다 확실히 많아요.` }
    : { state: "fail", big, text: `${range}로, 기준 ${th}개보다 확실히 적어요.` };
}

/** "진입 기회"까지 남은 거리. 수요의 모자란 폭 + 브랜드 수 구간 하한의 모자란 비율. 계산할 수 없으면 맨 뒤 */
export function distance(r: CategoryReport): number {
  if (r.verdict === "open") return -1;
  const gap = demandGap(r), ci = r.level.weighted.ci, th = r.thresholds.effBrandsOpenMin;
  if (gap === null || !ci) return Infinity;
  return gap + (r.decision.aiState === "dispersed" ? 0 : Math.max(0, th - ci[0]) / th);
}

export function byDistance(reports: CategoryReport[]): CategoryReport[] {
  const d = new Map(reports.map((r) => [r.key, distance(r)]));
  return [...reports].sort((a, b) => {
    const x = d.get(a.key)!, y = d.get(b.key)!;
    return x === y ? (b.demand.metrics.growth8w ?? -Infinity) - (a.demand.metrics.growth8w ?? -Infinity) || (a.key < b.key ? -1 : 1) : x - y;
  });
}

/** 조건표의 결과 칸: 통과했는지, 얼마나 모자란지 */
export function gateResult(r: CategoryReport, which: "demand" | "brand"): string {
  const g = which === "demand" ? demandGate(r) : brandGate(r);
  if (g.state === "pass") return "충족";
  if (g.state === "unclear") return "판단 보류";
  if (which === "brand") return "모자람";
  if (r.demand.metrics.seasonalOnly) return "계절 요인";
  const gap = demandGap(r)!;
  return gap > 0 ? `${points(gap)} 모자람` : "모자람";
}

/** 최근 판정이 어떻게 이어졌는지 한 문장. 기록이 한 주뿐이면 null */
export function historyLine(r: Pick<CategoryReport, "history">): string | null {
  const v = r.history.map((h) => h.verdict);
  if (v.length < 2) return null;
  const run = (end: number) => { let n = 1; while (end - n >= 0 && v[end - n] === v[end]) n++; return n; };
  const now = run(v.length - 1), label = VERDICT_LABEL[v[v.length - 1]];
  if (now > 1) return `${now}주째 ${label}${ieyo(label)}`;
  const before = run(v.length - 2), was = VERDICT_LABEL[v[v.length - 2]];
  const past = `${was}${ieyo(was) === "예요" ? "였어요" : "이었어요"}`;
  return before > 1 ? `지난주까지 ${before}주 연속 ${past}` : `지난주에는 ${past}`;
}

/** 한 브랜드가 품목 답변의 이만큼 이상에 나오면 "단골 브랜드"가 있다고 본다. 첫 화면에도 같은 값을 적는다 */
export const REGULAR_SHARE = 0.8;
export interface Rising { r: CategoryReport; s: SubItemReport; share: number; regular: boolean }

/** 쇼핑 클릭이 기준보다 더 는 품목, 많이 는 순서. 계절 요인, 표본 부족, AI 답변이 없는 품목은 뺀다 */
export function risingItems(reports: CategoryReport[]): Rising[] {
  return reports
    .flatMap((r) => r.subItems
      .filter((s) => s.metrics.sufficient && !s.metrics.seasonalOnly && (s.metrics.growth8w ?? 0) > r.thresholds.demandGrowthMin && s.answers > 0 && s.topBrand)
      .map((s) => { const share = s.topBrandAnswers / s.answers; return { r, s, share, regular: share >= REGULAR_SHARE }; }))
    .sort((a, b) => b.s.metrics.growth8w! - a.s.metrics.growth8w!);
}

/** 첫 화면의 발견. 는 품목이 없으면 null */
export function findingTitle(items: Rising[]): string | null {
  const n = items.length, k = items.filter((x) => x.regular).length;
  if (!n) return null;
  if (k === 0) return `수요가 느는 품목 ${n}개에는 아직 AI의 단골 브랜드가 없어요`;
  if (k === n) return n === 1 ? "수요가 느는 품목 1개에는 이미 AI의 단골 브랜드가 있어요" : `수요가 느는 품목 ${n}개 모두 AI의 단골 브랜드가 있어요`;
  return `수요가 느는 품목 ${n}개 중 ${k}개는 AI의 단골 브랜드가 있어요`;
}

/** 근거로 보여 줄 품목: 단골이 있는 품목 가운데 많이 는 둘과, 1위 브랜드의 비중이 가장 낮은 하나 */
export function findingExamples(items: Rising[]): Rising[] {
  const regular = items.filter((x) => x.regular), loose = items.filter((x) => !x.regular).sort((a, b) => a.share - b.share);
  const picked = [...regular.slice(0, loose.length ? 2 : 3), ...loose.slice(0, regular.length ? 1 : 3)];
  return picked.length ? picked : items.slice(0, 3);
}

/** 품목 하나로 좁혔을 때와 카테고리 전체를 견준 한 문장 */
export function findingNote({ r, s, regular }: Rising): string {
  if (!regular) return "1위 브랜드도 빠지는 답변이 많아서 상대적으로 틈이 있어요.";
  const total = r.level.unweighted.nAnswers, all = r.topBrands.find((b) => b.brand === s.topBrand), name = shortName(r);
  if (r.topBrands[0]?.brand === s.topBrand) return `${name} 전체에서도 가장 많이 나온 브랜드예요 (${total}번 중 ${all!.answers}번).`;
  return all ? `${name} 전체로 보면 ${total}번 중 ${all.answers}번뿐이라, 품목으로 좁혀야 보여요.` : `${name} 전체 상위 브랜드에는 없어서, 품목으로 좁혀야 보여요.`;
}

/** 는 품목이 작년 같은 때와 견줘 어떤지. 덜한 품목이 없으면 null */
export function lastYearNote(items: Rising[]): string | null {
  const down = items.filter((x) => (x.s.metrics.yoy ?? 0) < 0).length;
  if (!down) return null;
  return `${down === items.length ? (down === 1 ? "이 품목도" : `${down}개 모두`) : `${items.length}개 중 ${down}개는`} 작년 같은 때보다는 클릭이 적어요.`;
}

/** 상세 화면의 결론 두 문장 */
export function headline(r: CategoryReport): [string, string] {
  const { aiState, demandUp } = r.decision, gap = demandGap(r), dm = r.demand.metrics;
  const ai = r.level.weighted.eff === null ? "AI 답변이 아직 부족해요."
    : aiState === "dispersed" ? "여러 브랜드가 고루 나와요."
    : aiState === "concentrated" ? "AI 답변이 소수 브랜드에 몰려 있어요."
    : "브랜드 수가 기준에 걸쳐 있어요.";
  const demand = gap === null ? "쇼핑 수요는 확인하지 못했어요."
    : demandUp ? (aiState === "dispersed" ? "쇼핑 수요도 늘고 있어요." : "쇼핑 수요는 늘고 있어요.")
    : dm.seasonalOnly ? "수요 증가는 계절 요인이에요."
    : gap > 0 && gap <= 0.03 ? `수요가 ${points(gap)} 모자라요.`
    : dm.growth8w! <= -r.thresholds.demandGrowthMin ? "쇼핑 수요는 줄고 있어요."
    : "수요 증가가 기준에 못 미쳐요.";
  return [ai, demand];
}

/** 첫 화면의 결론. sorted 는 byDistance 순서 */
export function homeHeadline(sorted: CategoryReport[]): { title: string; lead: string } {
  const open = sorted.filter((r) => r.verdict === "open");
  if (open.length) {
    const names = open.slice(0, 3).map(shortName).join(", ");
    return { title: `진입 기회는 ${open.length}곳이에요`, lead: `${names}${open.length > 3 ? ` 등 ${open.length}곳` : ""}에서 쇼핑 수요가 늘고, AI 답변에는 아직 여러 브랜드가 고루 나와요.` };
  }
  const near = sorted[0];
  if (!near || distance(near) === Infinity) return { title: "진입 기회는 없어요", lead: "이번 주에는 두 기준을 모두 넘은 카테고리가 없어요." };
  return { title: "진입 기회는 없어요", lead: `기준에 가장 가까운 곳은 ${shortName(near)}${ieyo(shortName(near))}. ${headline(near).join(" ")}` };
}

/** 받침이 있으면 "이에요", 없으면 "예요" */
export function ieyo(word: string): string {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 > 0 ? "이에요" : "예요";
}
