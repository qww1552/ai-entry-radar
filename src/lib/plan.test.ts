import { describe, expect, it } from "vitest";
import { gapReport } from "@/metrics/gaps";
import { siteOf, type Answer, type Slot } from "@/metrics/answers";
import type { CategoryReport } from "@/metrics/report";
import { gapLine, missingBySlot, planItems, planMemo, planSources, widerItems } from "./plan";

const weeks = ["2026-12-13", "2026-12-20"];
const ans = (week: string, slot: Slot, brands: string[], sources: [string, string][] = [], method = "alias"): Answer => ({
  week, question: "q1", slot, weight: 1, brands, entities: brands.map((b) => ({ id: b, name: b, brand: b, method })), citationTypes: [], sources: sources.map(([domain, type]) => ({ domain, type })),
});
const answers = [
  ans(weeks[0], "chatgpt", ["가", "나"], [["blog.naver.com", "portal"]]),
  ans(weeks[1], "chatgpt", ["나", "다"], [["glowpick.com", "directory"], ["brand.com", "other"], ["genrank.com", "other"]]),
  ans(weeks[0], "claude", ["나"], [["glowpick.com", "directory"], ["brand.com", "other"]]),
  ans(weeks[1], "claude", ["가"]),
];
const g = gapReport(answers, "가", weeks);
const report = (label: string, id: string, a: Answer[]) => ({
  key: "k", name: "커피머신", asOfWeek: weeks[1], openQuestions: [{ slug: id, text: `${label} 추천해 줘` }],
  subItems: [{ label, answers: a.length, topBrand: "가", topBrandAnswers: a.filter((x) => x.brands.includes("가")).length, questionSlugs: [id], gaps: gapReport(a, "가", weeks), metrics: { sufficient: true, growth8w: 0.2, yoy: -0.1, seasonalOnly: false } }],
}) as unknown as CategoryReport;

describe("1위 브랜드가 빠진 답변", () => {
  it("빠진 답변만 골라 브랜드와 출처를 답변마다 한 번씩 센다", () => {
    expect(g.missing.map((m) => [m.week, m.slot])).toEqual([[weeks[1], "chatgpt"], [weeks[0], "claude"]]);
    expect(g.brands).toEqual([{ brand: "나", answers: 2 }, { brand: "다", answers: 1 }]);
    expect(g.sources.map((s) => [s.domain, s.answers])).toEqual([["brand.com", 2], ["glowpick.com", 2]]);
    expect(g.grid.find((x) => x.slot === "chatgpt")!.cells).toEqual([[1, 1], [0, 1]]);
    expect(g.grid.find((x) => x.slot === "gemini")!.cells).toEqual([[0, 0], [0, 0]]);
  });
  it("브랜드가 아닌 첫 단어와 모델 번호는 대신 나온 브랜드에서 뺀다", () => {
    expect(gapReport([ans(weeks[1], "claude", ["무선", "S10", "오르테"], [], "first_token")], "가", weeks).brands.map((b) => b.brand)).toEqual(["오르테"]);
  });
  it("같은 사이트의 여러 주소를 모은다", () => {
    expect(["www.a.com", "m.blog.naver.com", "awa001.tistory.com"].map(siteOf)).toEqual(["a.com", "blog.naver.com", "tistory.com"]);
  });
});

describe("진입 검토안", () => {
  const [item] = planItems([report("반자동", "q1", answers)]);
  it("할 일이 분명한 출처를 먼저 고르고 기타는 골라 두지 않는다", () => {
    expect(planSources(g).map((s) => [s.domain, s.picked])).toEqual([["glowpick.com", true], ["brand.com", false]]);
  });
  it("최근 주에도 빠진 AI 를 앞에 둔다", () => {
    expect(missingBySlot(g).map((x) => [x.slot, x.missing, x.latest])).toEqual([["chatgpt", 1, true], ["claude", 1, false]]);
  });
  it("문서에 질문, 빠진 횟수, 출처가 들어간다", () => {
    const m = planMemo(item, "https://x/item/q1/");
    expect(m.head).toContain('"반자동 추천해 줘" https://www.genrank.com/ko-kr/q/q1');
    expect(m.head).toContain("가 없이 나온 답변 2번: ChatGPT 1번(12/20 주), Claude 1번(12/13 주)");
    expect(m.lines[0]).toContain("글로우픽 (glowpick.com): 빠진 답변 2번 중 2번이 인용");
    expect(m.tail).toContain("반드시 언급하지는 않음");
  });
  it("빠진 답변이 없으면 다른 품목을 권하고, 틈이 더 큰 품목을 찾는다", () => {
    const all = [...planItems([report("캡슐", "q2", [answers[3]])]), item];
    expect(gapLine(all[0])).toContain("다른 품목을 먼저");
    expect(planMemo(all[0], "u").head).toContain("답변이 없음");
    expect(widerItems(all[0], all).map((x) => x.id)).toEqual(["q1"]);
  });
  it("예전 계산 결과처럼 자료가 없으면 품목을 만들지 않는다", () => {
    const r = report("반자동", "q1", answers);
    delete r.subItems[0].gaps;
    expect(planItems([r])).toEqual([]);
  });
});
