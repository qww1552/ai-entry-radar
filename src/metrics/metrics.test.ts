import { describe, expect, it } from "vitest";
import { makeResolver, firstToken } from "./brands";
import { slotOf, toAnswers, type Answer, type Slot } from "./answers";
import { brandCounts, consensus, hhiTrend, newEntrantRate, pooledEff, rankMobility } from "./aiMetrics";
import { olsSlope, rng, percentileCi } from "./stats";
import { combineGroups, demandMetrics } from "./demand";
import { decide, type Thresholds, type VerdictInput } from "./verdict";
import { parseCsv } from "@/lib/csv";

const ans = (week: string, slot: Slot, brands: string[], question = "q1", weight = 1): Answer =>
  ({ week, question, slot, weight, brands, entities: [], citationTypes: [], sources: [] });

describe("csv", () => {
  it("따옴표 안 쉼표와 이스케이프", () => {
    const rows = parseCsv('a,b\n"x, y","say ""hi"""\n');
    expect(rows).toEqual([{ a: "x, y", b: 'say "hi"' }]);
  });
});

describe("브랜드 롤업", () => {
  const r = makeResolver(
    [{ brand: "삼성", aliases: "삼성전자|Samsung|비스포크" }, { brand: "LG", aliases: "LG전자|LG" }],
    [{ entity_name: "NSF Certified for Sport", brand: "" }, { entity_name: "아이콘 얼음정수기", brand: "코웨이" }],
  );
  it("별칭 앞부분 일치, 대소문자 무시, 긴 별칭 우선", () => {
    expect(r.resolve("samsung Bespoke Jet AI")).toEqual({ brand: "삼성", method: "alias" });
    expect(r.resolve("LG전자 코드제로")).toEqual({ brand: "LG", method: "alias" });
  });
  it("override 와 브랜드 아님", () => {
    expect(r.resolve("아이콘 얼음정수기").brand).toBe("코웨이");
    expect(r.resolve("NSF Certified for Sport").method).toBe("not_brand");
  });
  it("모르는 이름은 첫 단어", () => {
    expect(r.resolve("드리미 X50 Ultra")).toEqual({ brand: "드리미", method: "first_token" });
    expect(firstToken("(신제품) 로보락 S10")).toBe("로보락");
  });
});

describe("답변 변환", () => {
  it("은퇴 서비스와 실패 응답은 빼고, 한 답변 안의 같은 브랜드는 한 번만 센다", () => {
    const r = makeResolver([{ brand: "삼성", aliases: "삼성" }], []);
    const body = {
      question: { slug: "q", text: "", status: "active", categories: [] }, week_start: "2026-12-20", methodology_version: "7.2",
      responses: [
        { model_id: "openai/gpt-6-luna", status: "ok" as const, entities: [{ id: "1", name: "삼성 A", rank: 1 }, { id: "2", name: "삼성 B", rank: 2 }, { id: "3", name: "LG C", rank: 3 }] },
        { model_id: "serpapi/google-ai-mode", status: "ok" as const, entities: [{ id: "1", name: "삼성 A", rank: 1 }] },
        { model_id: "anthropic/claude-haiku-5.5", status: "failed" as const },
        { model_id: "serpapi/naver-ai-overview", status: "empty" as const, entities: [] },
      ],
    };
    const a = toAnswers(body, { chatgpt: 0.25, "naver-briefing": 0.23 } as Record<Slot, number>, r);
    expect(a).toHaveLength(2);
    expect(a[0].brands).toEqual(["삼성", "LG"]);
    expect(a[1].brands).toEqual([]);
    expect(slotOf("google/gemini-3.6-flash")).toBe("gemini");
    expect(slotOf("microsoft/copilot")).toBeNull();
  });
});

describe("AI 지표", () => {
  it("가중치를 곱한 언급 수", () => {
    const c = brandCounts([ans("w", "chatgpt", ["a", "b"], "q", 0.5), ans("w", "claude", ["a"], "q", 0.25)], true);
    expect(c.get("a")).toBeCloseTo(0.75);
    expect(c.get("b")).toBeCloseTo(0.5);
  });

  it("부트스트랩은 시드가 같으면 같은 결과", () => {
    const strata = [[ans("w", "chatgpt", ["a", "b"]), ans("w", "claude", ["a"]), ans("w", "gemini", ["c"]), ans("w", "chatgpt", ["d", "a"])]];
    const bo = { iterations: 200, seed: 7, ciLevel: 0.95 };
    const x = pooledEff(strata, false, bo, "k");
    const y = pooledEff(strata, false, bo, "k");
    expect(x).toEqual(y);
    expect(x.eff).toBeCloseTo(1 / ((3 / 6) ** 2 + 3 * (1 / 6) ** 2));
    expect(x.ci![0]).toBeLessThanOrEqual(x.ci![1]);
  });

  it("집중이 뚜렷하게 커지는 시계열은 양의 기울기, CI가 0 위", () => {
    const weeks = ["w1", "w2", "w3", "w4", "w5", "w6"];
    const byWeek = new Map<string, Answer[]>();
    weeks.forEach((w, i) => {
      const as: Answer[] = [];
      for (let q = 0; q < 40; q++) {
        // 주차가 지날수록 'a' 만 말하는 답변 비율이 커진다
        as.push(ans(w, "chatgpt", q < 8 + i * 6 ? ["a"] : [`b${q}`], `q${q}`));
      }
      byWeek.set(w, as);
    });
    const t = hhiTrend(byWeek, weeks, false, { iterations: 300, seed: 1, ciLevel: 0.95 }, "t");
    expect(t.slope!).toBeGreaterThan(0);
    expect(t.ciLow!).toBeGreaterThan(0);
    expect(t.questions).toBe(40);
  });

  it("추세는 모든 주에 있는 질문만 쓴다", () => {
    const byWeek = new Map<string, Answer[]>([
      ["w1", [ans("w1", "chatgpt", ["a"], "q1"), ans("w1", "chatgpt", ["b"], "old")]],
      ["w2", [ans("w2", "chatgpt", ["a"], "q1"), ans("w2", "chatgpt", ["c"], "new")]],
    ]);
    expect(hhiTrend(byWeek, ["w1", "w2"], false, { iterations: 10, seed: 1, ciLevel: 0.95 }, "x").questions).toBe(1);
  });

  it("신규 진입률, 순위 이동성, 합의도", () => {
    const byWeek = new Map<string, Answer[]>([
      ["w1", [ans("w1", "chatgpt", ["a", "b"])]],
      ["w2", [ans("w2", "chatgpt", ["a", "c"])]],
    ]);
    expect(newEntrantRate(byWeek, ["w1", "w2"], 1, 2, 1, false)).toBeCloseTo(0.5);
    const m = (o: Record<string, number>) => new Map(Object.entries(o));
    expect(rankMobility(m({ a: 3, b: 2 }), m({ b: 3, a: 2 }), 2)).toBe(1);
    const c = consensus([ans("w", "chatgpt", ["a"]), ans("w", "chatgpt", ["a"]), ans("w", "claude", ["b"])]);
    expect(c.top).toBe("a");
    expect(c.value).toBeCloseTo(0.5);
  });
});

describe("통계", () => {
  it("OLS 기울기와 결정적 난수", () => {
    expect(olsSlope([0, 1, 2], [1, 3, 5])).toBeCloseTo(2);
    expect(olsSlope([1], [1])).toBeNull();
    const a = rng(42), b = rng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(percentileCi([1, 2, 3, 4, 5], 0.5)).toEqual([2, 4]);
  });
});

describe("수요", () => {
  const periods = Array.from({ length: 70 }, (_, i) => `p${String(i).padStart(3, "0")}`);
  it("빠진 주는 0으로 채우고 묶음을 합친다", () => {
    const s = combineGroups([[{ period: "p001", ratio: 2 }], [{ period: "p001", ratio: 3 }, { period: "p002", ratio: 1 }]], ["p000", "p001", "p002"]);
    expect(s.map((p) => p.ratio)).toEqual([0, 5, 1]);
  });
  it("8주 증가율과 계절성 플래그", () => {
    const r = periods.map((_, i) => {
      const fromEnd = periods.length - 1 - i;
      // 최근 8주 20, 그 전 10. 52주 전 같은 시기에도 똑같이 올랐다 → 계절성
      const yr = fromEnd % 52;
      return yr < 8 ? 20 : 10;
    });
    const d = demandMetrics(periods.map((week, i) => ({ week, ratio: r[i] })), { growthThreshold: 0.1 });
    expect(d.growth8w).toBeCloseTo(1);
    expect(d.seasonalFlag).toBe(true);
    expect(d.seasonAdjusted8w).toBeCloseTo(0);
    expect(d.seasonalOnly).toBe(true);
    expect(d.sufficient).toBe(true);
  });
  it("작년보다 기준 넘게 더 올랐으면 계절 요인으로 보지 않는다", () => {
    const at = (thisYear: number, lastYear: number) => demandMetrics(periods.map((week, i) => {
      const fromEnd = periods.length - 1 - i;
      return { week, ratio: fromEnd < 8 ? thisYear : fromEnd >= 52 && fromEnd < 60 ? lastYear : 10 };
    }), { growthThreshold: 0.1 });
    expect(at(20, 15).seasonalFlag).toBe(true);
    expect(at(20, 15).seasonalOnly).toBe(false);
    expect(at(15, 15).seasonalOnly).toBe(true);
    expect(at(13, 5).seasonalOnly).toBe(false); // 작년에 내렸으면 거르지 않는다
  });
  it("최근 16주에 빈 주가 있으면 부족", () => {
    const d = demandMetrics(periods.map((week, i) => ({ week, ratio: i === 65 ? 0 : 10 })), { growthThreshold: 0.1 });
    expect(d.sufficient).toBe(false);
  });
});

describe("판정", () => {
  const th: Thresholds = { demandGrowthMin: 0.1, effBrandsOpenMin: 15, minAnswersPerWeek: 30, minTrendWeeks: 4 };
  const base: VerdictInput = {
    answersThisWeek: 48, levelWeeks: 4,
    level: { eff: 20, ci: [17, 23] },
    trend: { slope: 0.001, ciLow: -0.002, ciHigh: 0.004, nWeeks: 8, questions: 8, weeks: [] },
    demand: { growth8w: 0.2, slope8w: 0.01, yoy: 0.1, lastYearGrowth8w: 0, seasonalFlag: false, seasonAdjusted8w: 0.2, seasonalOnly: false, sufficient: true, insufficientReason: null, recent8: 20, prev8: 16 },
    matchQuality: "exact", runFailed: false, majorVersionBreak: false,
  };
  it("수요 증가 + 분산 = 진입 기회", () => expect(decide(base, th).verdict).toBe("open"));
  it("수요 증가 + 집중 = 강자 선점", () => expect(decide({ ...base, level: { eff: 8, ci: [6, 10] } }, th).verdict).toBe("closing"));
  it("수요 정체 + 분산 = 수요 대기", () => expect(decide({ ...base, demand: { ...base.demand!, growth8w: 0.02 } }, th).verdict).toBe("cooling"));
  it("수요 정체 + 집중 = 진입 장벽", () => expect(decide({ ...base, level: { eff: 8, ci: [6, 10] }, demand: { ...base.demand!, growth8w: -0.2 } }, th).verdict).toBe("locked"));
  it("계절 요인뿐인 증가는 수요 증가로 치지 않는다", () => {
    const r = decide({ ...base, demand: { ...base.demand!, seasonalFlag: true, seasonalOnly: true } }, th);
    expect(r.demandUp).toBe(false);
    expect(r.verdict).toBe("cooling");
  });
  it("구간이 임계값에 걸치고 추세도 불명확하면 보류", () => {
    const r = decide({ ...base, level: { eff: 15, ci: [12, 18] } }, th);
    expect(r.verdict).toBe("hold");
    expect(r.aiState).toBe("unclear");
  });
  it("구간이 걸쳐도 추세가 뚜렷하면 추세로 판정", () => {
    const r = decide({ ...base, level: { eff: 15, ci: [12, 18] }, trend: { ...base.trend, slope: 0.01, ciLow: 0.004, ciHigh: 0.02 } }, th);
    expect(r.verdict).toBe("closing");
    expect(r.aiBasis).toBe("trend");
  });
  it("보류 조건: 표본 부족, 4주 미만, 측정 실패, 수요 부족", () => {
    expect(decide({ ...base, answersThisWeek: 20 }, th).verdict).toBe("hold");
    expect(decide({ ...base, levelWeeks: 3 }, th).verdict).toBe("hold");
    expect(decide({ ...base, runFailed: true }, th).verdict).toBe("hold");
    expect(decide({ ...base, demand: { ...base.demand!, sufficient: false, insufficientReason: "x" } }, th).holdReasons).toContain("x");
    expect(decide({ ...base, majorVersionBreak: true }, th).verdict).toBe("hold");
  });
});
