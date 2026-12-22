import { describe, expect, it } from "vitest";
import { genrankEntityUrl, genrankQuestionUrl } from "@/lib/genrank";
import type { Answer } from "./answers";
import { compareCategories, mainChannels, pickableQuestions, researchMemo, watchConditions } from "./nextSteps";
import { brandPagesOf, type CategoryReport } from "./report";

const q = (slug: string, eff: number | null, status = "active") => ({ slug, text: `${slug} 추천해 줘`, status, answers: 24, eff, hhi: 0.1, topBrand: "가", topShare: 0.2 });
const report = (o: { key?: string; aiState?: string; demandUp?: boolean | null; growth?: number | null; holdReasons?: string[]; ci?: [number, number] | null } = {}) => ({
  key: o.key ?? "products-a", name: "테스트", asOfWeek: "2026-12-20", verdictLabel: "굳은 시장", holdReasons: o.holdReasons ?? [],
  decision: { aiState: o.aiState ?? "concentrated", demandUp: o.demandUp === undefined ? false : o.demandUp },
  level: { weighted: { eff: 6.5, ci: o.ci === undefined ? [5.6, 7.4] : o.ci } },
  demand: { metrics: { growth8w: o.growth === undefined ? -0.18 : o.growth, sufficient: true } },
  thresholds: { demandGrowthMin: 0.1, effBrandsOpenMin: 15 },
  topBrands: [{ brand: "가" }, { brand: "나" }],
  citationMix: [{ type: "other", count: 5, share: 0.5 }, { type: "shopping", count: 3, share: 0.3 }, { type: "portal", count: 2, share: 0.2 }],
  openQuestions: [q("old", 12, "retired"), q("wide", 9.8), q("none", null), q("narrow", 3.5)],
}) as unknown as CategoryReport;

describe("이어서 할 일", () => {
  it("은퇴했거나 브랜드 언급이 없는 질문은 고를 수 없다", () => {
    expect(pickableQuestions(report()).map((x) => x.slug)).toEqual(["wide", "narrow"]);
  });
  it("판정 상태마다 다음에 볼 조건이 다르다", () => {
    expect(watchConditions(report())).toEqual([
      "쇼핑 클릭 증가율이 +10%를 넘는지 (지금 -18.0%)",
      "AI 답변의 실효 브랜드 수 구간이 15개 위로 올라가는지 (지금 5.6~7.4개)",
    ]);
    const hold = watchConditions(report({ aiState: "unclear", demandUp: true, growth: 0.54 }));
    expect(hold[0]).toContain("위에 머무는지");
    expect(hold[1]).toContain("15개를 벗어나는지");
  });
  it("값이 없어 보류됐으면 보류 사유를 보여 준다", () => {
    expect(watchConditions(report({ demandUp: null, ci: null, holdReasons: ["수요 데이터가 없습니다"] }))).toEqual(["수요 데이터가 없습니다"]);
  });
  it("채널에서 기타를 뺀다", () => {
    expect(mainChannels(report()).map((c) => c.label)).toEqual(["쇼핑몰", "포털"]);
  });
  it("견줄 카테고리는 자신과 집중된 곳을 빼고 증가율 순", () => {
    const all = [report(), report({ key: "b", aiState: "dispersed", growth: 0.01 }), report({ key: "c", aiState: "dispersed", growth: 0.07 }), report({ key: "d", growth: 0.9 })];
    expect(compareCategories(all[0], all).map((x) => x.key)).toEqual(["c", "b"]);
  });
  it("메모에 고른 질문, 원본 주소, 출처가 들어간다", () => {
    const r = report();
    const memo = researchMemo(r, pickableQuestions(r)[1], "https://example.com/category/products-a/");
    expect(memo).toContain("narrow 추천해 줘");
    expect(memo).toContain(genrankQuestionUrl("narrow"));
    expect(memo).toContain("출처: GenRank.com, 네이버 데이터랩");
  });
});

describe("GenRank 원본 페이지", () => {
  it("한글 slug 를 주소로 바꾼다", () => {
    expect(genrankEntityUrl("위닉스")).toBe("https://www.genrank.com/ko-kr/e/%EC%9C%84%EB%8B%89%EC%8A%A4");
  });
  it("제품보다 브랜드 이름의 엔티티를 고르고, 없으면 많이 언급된 제품", () => {
    const e = (id: string, name: string, brand: string, isBrand = false) => ({ id, slug: `s-${id}`, name, brand, method: "alias", isBrand });
    const a = (entities: Answer["entities"]) => ({ entities }) as Answer;
    const pages = brandPagesOf([[a([e("1", "삼성 제트", "삼성"), e("3", "로보 X", "로보")]), a([e("1", "삼성 제트", "삼성"), e("2", "삼성전자", "삼성", true)]), a([e("4", "로보 Y", "로보")]), a([e("4", "로보 Y", "로보")])]]);
    expect(pages.get("삼성")).toEqual({ slug: "s-2", name: "삼성전자" });
    expect(pages.get("로보")?.slug).toBe("s-4");
  });
});
