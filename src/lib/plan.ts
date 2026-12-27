/**
 * 진입 검토안: 단골 브랜드가 빠진 AI 답변과 그 답변이 인용한 출처를 기획 문서 한 장으로 옮긴다. 순수 함수.
 * 센 값을 문장으로 옮길 뿐 새 판정을 만들지 않는다. 출처에 실리면 AI 가 언급한다고 약속하지도 않는다.
 */
import { SLOTS, type Slot } from "@/metrics/answers";
import type { CategoryReport, SubItemReport } from "@/metrics/report";
import type { GapReport, SourceCount } from "@/metrics/gaps";
import { CITATION_LABEL, shortWeek, signedPct } from "./format";
import { genrankQuestionUrl } from "./genrank";
import { REGULAR_SHARE, shortName } from "./view";

export interface PlanItem { id: string; r: CategoryReport; s: SubItemReport & { gaps: GapReport; topBrand: string } }

/** 검토안을 만들 수 있는 품목. 주소에는 그 품목을 묻는 첫 GenRank 질문의 이름을 쓴다 */
export function planItems(reports: CategoryReport[]): PlanItem[] {
  return reports.flatMap((r) => r.subItems.flatMap((s) => (s.gaps && s.topBrand && s.answers > 0 ? [{ id: s.questionSlugs[0], r, s: s as PlanItem["s"] }] : [])));
}

export const slotLabel = (slot: Slot) => SLOTS.find((s) => s.slot === slot)!.label;

const SITE_LABEL: Record<string, string> = {
  "blog.naver.com": "네이버 블로그", "cafe.naver.com": "네이버 카페", "kin.naver.com": "네이버 지식iN", "product.shopping.naver.com": "네이버 쇼핑",
  "content.shopping.naver.com": "네이버 쇼핑", "tistory.com": "티스토리", "brunch.co.kr": "브런치", "youtube.com": "유튜브", "instagram.com": "인스타그램",
  "reddit.com": "레딧", "glowpick.com": "글로우픽", "hwahae.co.kr": "화해", "oliveyoung.co.kr": "올리브영", "coupang.com": "쿠팡", "danawa.com": "다나와",
  "prod.danawa.com": "다나와", "dpg.danawa.com": "다나와 DPG", "plan.danawa.com": "다나와 기획전", "price.enuri.com": "에누리", "gsshop.com": "GS샵",
  "shopping.google.com": "구글 쇼핑", "nosearch.com": "노써치", "namu.wiki": "나무위키", "a-ha.io": "아하", "clien.net": "클리앙", "quasarzone.com": "퀘이사존",
  "esquirekorea.co.kr": "에스콰이어 코리아", "health.chosun.com": "헬스조선",
};
export const siteLabel = (domain: string) => SITE_LABEL[domain] ?? domain;

const TODO: Record<string, string> = {
  shopping: "상품 페이지에 이 질문의 조건을 그대로 적기",
  portal: "질문의 조건에 맞춘 비교 글이나 사용 후기 싣기",
  directory: "제품을 등록하고 실제 후기 쌓기",
  media: "추천 기사에 넣을 제품으로 제안하기",
  social: "쓰는 장면을 보여 주는 영상이나 게시물 올리기",
  community: "사람들이 실제로 묻는 말과 불만 확인하기",
};
export const sourceTodo = (type: string) => TODO[type] ?? "어떤 글이 인용됐는지 열어 보고, 우리 제품도 실을 수 있는 곳인지 확인하기";

/** 고를 출처: 무엇을 하면 되는지 분명한 유형을 먼저, 많이 인용된 순. 앞의 셋을 골라 둔다 */
export function planSources(g: GapReport): (SourceCount & { picked: boolean })[] {
  const sorted = [...g.sources].sort((a, b) => Number(b.type in TODO) - Number(a.type in TODO) || b.answers - a.answers);
  return sorted.slice(0, 7).map((s, i) => ({ ...s, picked: i < 3 && s.type in TODO }));
}

/** AI 서비스별로 1위 브랜드가 빠진 횟수, 많은 순 */
export function missingBySlot(g: GapReport): { slot: Slot; label: string; missing: number; total: number; latest: boolean }[] {
  return g.grid.map(({ slot, cells }) => ({
    slot, label: slotLabel(slot),
    missing: cells.reduce((n, [hit, all]) => n + all - hit, 0), total: cells.reduce((n, [, all]) => n + all, 0),
    latest: cells.length > 0 && cells[cells.length - 1][1] > cells[cells.length - 1][0],
  })).filter((x) => x.missing > 0).sort((a, b) => b.missing - a.missing || Number(b.latest) - Number(a.latest));
}

/** 틈이 얼마나 되는지 한 문장 */
export function gapLine({ s }: PlanItem): string {
  const miss = s.gaps.missing.length, share = miss / s.answers;
  if (!miss) return "빠진 답변이 없어서, 지금은 다른 품목을 먼저 보는 편이 나아요.";
  if (share <= 0.1) return "틈이 아주 좁아요. 다른 품목과 견줘 보고 정하세요.";
  if (1 - share >= REGULAR_SHARE) return "단골 브랜드가 있지만, 빠지는 답변도 있어요.";
  return "한 브랜드가 굳어지지 않은 품목이에요.";
}

/** 같은 카테고리에서 틈이 더 큰 품목 */
export function widerItems(item: PlanItem, all: PlanItem[], n = 3): PlanItem[] {
  const gap = (x: PlanItem) => x.s.gaps.missing.length / x.s.answers;
  return all.filter((x) => x.r.key === item.r.key && x.id !== item.id && gap(x) > gap(item)).sort((a, b) => gap(b) - gap(a)).slice(0, n);
}

export const sourceLine = (s: SourceCount, missing: number) =>
  `- ${siteLabel(s.domain)}${siteLabel(s.domain) === s.domain ? "" : ` (${s.domain})`}: 빠진 답변 ${missing}번 중 ${s.answers}번이 인용. 할 일: ${sourceTodo(s.type)}`;
export const NO_SOURCE = "- 아직 고르지 않음";

/** 붙여 넣을 검토안. 고른 출처만 화면에서 바뀌므로 앞, 출처, 뒤로 나눠 돌려준다 */
export function planMemo(item: PlanItem, pageUrl: string): { head: string; tail: string; lines: string[] } {
  const { r, s } = item, g = s.gaps, dm = s.metrics, miss = g.missing.length;
  const slots = missingBySlot(g);
  const weeksOf = (slot: Slot) => [...new Set(g.missing.filter((m) => m.slot === slot).map((m) => m.week))].sort().map(shortWeek).join(", ");
  const text = (slug: string) => r.openQuestions.find((q) => q.slug === slug)?.text ?? s.label;
  const head = [
    `[진입 검토안] ${s.label} (${r.asOfWeek} 주 기준)`, "",
    "1. 지금 상황",
    dm.sufficient ? `- 쇼핑 클릭: 최근 8주가 직전 8주보다 ${signedPct(dm.growth8w, 1)}${dm.yoy === null ? "" : `, 작년 같은 때보다 ${signedPct(dm.yoy, 1)}`}${dm.seasonalOnly ? " (계절 요인)" : ""}` : "- 쇼핑 클릭: 클릭이 적어 계산하지 않음",
    `- AI 답변: 최근 4주 ${s.answers}번 중 ${s.topBrandAnswers}번에 ${s.topBrand} 언급`,
    `- ${gapLine(item)}`, "",
    "2. 노릴 질문",
    ...s.questionSlugs.map((q) => `- "${text(q)}" ${genrankQuestionUrl(q)}`),
    ...(miss ? [
      `- ${s.topBrand} 없이 나온 답변 ${miss}번: ${slots.map((x) => `${x.label} ${x.missing}번(${weeksOf(x.slot)} 주)`).join(", ")}`,
      `- 그 답변에 나온 브랜드: ${g.brands.length ? g.brands.slice(0, 5).map((b) => `${b.brand} ${b.answers}번`).join(", ") : "없음 (브랜드를 언급하지 않은 답변)"}`,
    ] : [`- ${s.topBrand} 없이 나온 답변이 없음`]), "",
    "3. 먼저 나와야 할 출처",
  ].join("\n");
  const tail = ["",
    "4. 정하기 전에 확인할 것",
    `- 답변 ${s.answers}번으로 센 결과라, 다음 주 측정에서도 ${miss ? "같은 AI가 빠뜨리는지" : "빠진 답변이 생기는지"} 확인`,
    "- 출처에 실린다고 AI가 반드시 언급하지는 않음. AI 노출은 판매나 품질 순위가 아님", "",
    `근거: ${pageUrl}`, "출처: GenRank.com, 네이버 데이터랩. 계산: AI 빈자리",
  ].join("\n");
  return { head, tail, lines: planSources(g).map((x) => sourceLine(x, miss)) };
}

/** 고르는 칸에 쓸 묶음: 수요가 느는 품목 먼저, 그다음 카테고리별 */
export function planGroups(all: PlanItem[], risingIds: string[]): { label: string; items: PlanItem[] }[] {
  const rising = risingIds.flatMap((id) => all.find((x) => x.id === id) ?? []);
  const byCat = new Map<string, PlanItem[]>();
  for (const x of all) if (!risingIds.includes(x.id)) byCat.set(shortName(x.r), [...(byCat.get(shortName(x.r)) ?? []), x]);
  return [...(rising.length ? [{ label: "수요가 느는 품목", items: rising }] : []), ...[...byCat].map(([label, items]) => ({ label, items }))];
}
export const typeLabel = (type: string) => CITATION_LABEL[type] ?? type;
