import { describe, expect, it } from "vitest";
import { concentrationRatio, effectiveBrands, hhi, shares } from "./concentration";

const m = (o: Record<string, number>) => new Map(Object.entries(o));

describe("concentration", () => {
  it("균등한 4개 브랜드면 HHI 0.25, 실효 브랜드 수 4", () => {
    const c = m({ a: 10, b: 10, c: 10, d: 10 });
    expect(hhi(c)).toBeCloseTo(0.25);
    expect(effectiveBrands(c)).toBeCloseTo(4);
  });

  it("독점이면 HHI 1, 실효 브랜드 수 1", () => {
    expect(hhi(m({ a: 7 }))).toBe(1);
    expect(effectiveBrands(m({ a: 7, b: 0 }))).toBe(1);
  });

  it("CR3는 상위 3개 점유율 합", () => {
    expect(concentrationRatio(m({ a: 5, b: 3, c: 1, d: 1 }))).toBeCloseTo(0.9);
  });

  it("언급이 없으면 null (판정 보류 대상)", () => {
    expect(hhi(m({}))).toBeNull();
    expect(effectiveBrands(m({ a: 0 }))).toBeNull();
    expect(shares(m({})).size).toBe(0);
  });

  it("음수 건수는 거부", () => {
    expect(() => hhi(m({ a: -1 }))).toThrow(RangeError);
  });
});
