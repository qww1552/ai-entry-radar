import { describe, expect, it } from "vitest";
import type { CategoryReport } from "@/metrics/report";
import { brandGate, byDistance, demandGap, demandGate, distance, headline, homeHeadline, ieyo } from "./view";

type Over = { key?: string; name?: string; verdict?: string; growth?: number | null; seasonalOnly?: boolean; adjusted?: number; demandUp?: boolean | null; aiState?: string; aiBasis?: string; ci?: [number, number] | null };
const report = (o: Over = {}) => ({
  key: o.key ?? "k", name: o.name ?? "커피머신", verdict: o.verdict ?? "cooling",
  thresholds: { demandGrowthMin: 0.1, effBrandsOpenMin: 15 },
  decision: { demandUp: o.demandUp === undefined ? false : o.demandUp, aiState: o.aiState ?? "dispersed", aiBasis: o.aiBasis ?? "level" },
  demand: { metrics: { growth8w: o.growth === undefined ? 0.095 : o.growth, lastYearGrowth8w: 0.5, seasonalOnly: o.seasonalOnly ?? false, seasonAdjusted8w: o.adjusted ?? null, insufficientReason: null } },
  level: { weighted: { eff: 20, ci: o.ci === undefined ? [17, 23] : o.ci } },
}) as unknown as CategoryReport;

describe("화면 문장", () => {
  it("모자란 수요를 %p 로 말한다", () => {
    expect(demandGap(report())).toBeCloseTo(0.005);
    expect(demandGate(report()).text).toContain("0.5%p 모자라요");
    expect(headline(report())).toEqual(["여러 브랜드가 고루 나와요.", "수요가 0.5%p 모자라요."]);
  });
  it("계절 요인이면 작년 증가를 밝히고 통과시키지 않는다", () => {
    const r = report({ growth: 0.54, seasonalOnly: true, adjusted: 0.02 });
    expect(demandGate(r)).toMatchObject({ state: "fail", big: "+54.0%" });
    expect(demandGate(r).text).toContain("+50.0%");
    expect(demandGap(r)).toBeCloseTo(0.08);
  });
  it("브랜드 수 구간이 기준에 걸치면 보류, 추세로 정했으면 그렇게 말한다", () => {
    expect(brandGate(report({ aiState: "unclear", ci: [14, 19] })).state).toBe("unclear");
    expect(brandGate(report({ aiBasis: "trend", ci: [14, 19] }))).toMatchObject({ state: "pass" });
    expect(brandGate(report({ aiBasis: "trend", ci: [14, 19] })).text).toContain("추세");
  });
  it("가까운 순서: 진입 기회, 모자란 폭이 작은 순, 계산할 수 없는 곳은 맨 뒤", () => {
    const list = [report({ key: "none", growth: null, demandUp: null }), report({ key: "far", growth: -0.3 }), report({ key: "near" }), report({ key: "open", verdict: "open", demandUp: true, growth: 0.2 })];
    expect(byDistance(list).map((r) => r.key)).toEqual(["open", "near", "far", "none"]);
    expect(distance(list[0])).toBe(Infinity);
  });
  it("첫 화면 결론은 진입 기회 수에 따라 바뀐다", () => {
    expect(homeHeadline([report()])).toEqual({ title: "진입 기회는 없어요", lead: "기준에 가장 가까운 곳은 커피머신이에요. 여러 브랜드가 고루 나와요. 수요가 0.5%p 모자라요." });
    expect(homeHeadline([report({ verdict: "open", demandUp: true })]).title).toBe("진입 기회는 1곳이에요");
    expect(homeHeadline([]).title).toBe("진입 기회는 없어요");
  });
  it("조사를 받침에 맞춘다", () => {
    expect([ieyo("커피머신"), ieyo("청소기"), ieyo("TV")]).toEqual(["이에요", "예요", "예요"]);
  });
});
