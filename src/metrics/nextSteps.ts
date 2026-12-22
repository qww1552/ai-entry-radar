/**
 * 판정을 본 뒤 이어서 할 일. 저장된 지표를 고르고 문장으로 옮길 뿐, 새 판정이나 권유를 만들지 않는다.
 */
import { CITATION_LABEL, num, signedPct } from "@/lib/format";
import { genrankCategoryUrl, genrankQuestionUrl } from "@/lib/genrank";
import type { CategoryReport } from "./report";

/** 고를 수 있는 질문: 지금도 측정하는 질문만, 답이 넓게 퍼진 순 (openQuestions 의 순서를 따른다) */
export function pickableQuestions(r: CategoryReport) {
  return r.openQuestions.filter((q) => q.status === "active" && q.eff !== null);
}

/** 이 판정이 바뀌려면 무엇이 달라져야 하는지. 표본·측정 문제로 보류됐으면 그 사유를 그대로 적는다. */
export function watchConditions(r: CategoryReport): string[] {
  const th = r.thresholds, d = r.decision, out: string[] = [];
  const g = r.demand.metrics.growth8w, ci = r.level.weighted.ci;
  const dm = r.demand.metrics;
  if (d.demandUp === false && dm.seasonalOnly) out.push(`쇼핑 클릭이 작년 같은 시기의 증가(${signedPct(dm.lastYearGrowth8w)})보다 뚜렷하게 더 오르는지 (지금 ${signedPct(g, 1)})`);
  else if (d.demandUp === false) out.push(`쇼핑 클릭 증가율이 ${signedPct(th.demandGrowthMin)}를 넘는지 (지금 ${signedPct(g, 1)})`);
  if (d.demandUp === true) out.push(`쇼핑 클릭 증가율이 ${signedPct(th.demandGrowthMin)} 위에 머무는지 (지금 ${signedPct(g, 1)})`);
  if (ci) {
    const now = `지금 ${num(ci[0])}~${num(ci[1])}개`;
    if (d.aiState === "concentrated") out.push(`AI 답변의 실효 브랜드 수 구간이 ${th.effBrandsOpenMin}개 위로 올라가는지 (${now})`);
    else if (d.aiState === "dispersed") out.push(`AI 답변의 실효 브랜드 수 구간이 ${th.effBrandsOpenMin}개 아래로 내려가는지 (${now})`);
    else out.push(`AI 답변의 실효 브랜드 수 구간이 ${th.effBrandsOpenMin}개를 벗어나는지 (${now})`);
  }
  return out.length ? out : r.holdReasons;
}

/** 인용이 많은 출처 유형. 어떤 채널인지 말해 주지 않는 기타·미분류는 뺀다. */
export function mainChannels(r: CategoryReport, n = 2) {
  return r.citationMix.filter((c) => c.type !== "other" && c.type !== "unclassified").slice(0, n)
    .map((c) => ({ label: CITATION_LABEL[c.type] ?? c.type, share: c.share }));
}

/** 함께 견줄 카테고리: AI 답변이 여러 브랜드로 퍼진 곳 가운데 쇼핑 클릭 증가율이 높은 순 */
export function compareCategories(r: CategoryReport, all: CategoryReport[], n = 2): CategoryReport[] {
  return all
    .filter((x) => x.key !== r.key && x.decision.aiState === "dispersed" && x.demand.metrics.sufficient && x.demand.metrics.growth8w !== null)
    .sort((a, b) => b.demand.metrics.growth8w! - a.demand.metrics.growth8w! || (a.key < b.key ? -1 : 1))
    .slice(0, n);
}

/** 기획 문서에 붙여 넣는 조사 메모 (일반 텍스트) */
export function researchMemo(r: CategoryReport, q: CategoryReport["openQuestions"][number] | undefined, pageUrl: string): string {
  const l = r.level.weighted;
  const channels = mainChannels(r);
  const lines = [
    `[${r.name}] ${r.verdictLabel} (${r.asOfWeek} 주 기준)`,
    `쇼핑 클릭: 최근 8주가 직전 8주 대비 ${signedPct(r.demand.metrics.growth8w, 1)} (네이버 상대 지수)`,
    `AI 답변: 실효 브랜드 ${num(l.eff)}개 (95% 구간 ${num(l.ci?.[0])}~${num(l.ci?.[1])}), 많이 언급된 브랜드 ${r.topBrands.slice(0, 3).map((b) => b.brand).join(", ") || "없음"}`,
  ];
  if (q) lines.push(`살펴볼 질문: "${q.text}" 실효 브랜드 ${num(q.eff)}개, 가장 많이 언급된 브랜드 ${q.topBrand ?? "없음"} (${genrankQuestionUrl(q.slug)})`);
  if (channels.length) lines.push(`AI가 많이 인용한 출처: ${channels.map((c) => `${c.label} ${Math.round(c.share * 100)}%`).join(", ")}`);
  lines.push("다음 측정에서 볼 것:", ...watchConditions(r).map((w) => `- ${w}`));
  lines.push(`판정과 근거: ${pageUrl}`, `원본 순위: ${genrankCategoryUrl(r.key)}`);
  lines.push("출처: GenRank.com, 네이버 데이터랩. 판정과 지표는 AI 빈자리의 계산값이며, AI 노출은 판매나 품질 순위가 아닙니다.");
  return lines.join("\n");
}
