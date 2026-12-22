import { describe, expect, it } from "vitest";
import { decodeFeed, encodeFeed } from "./feedStore";

const json = JSON.stringify({ asOfWeek: "2026-12-20", reports: [{ key: "k", name: "커피머신" }] });

describe("자동 배포용 계산 결과 보관", () => {
  it("올린 그대로 돌려받는다 (앞뒤에 안내문이 섞여도)", () => {
    expect(decodeFeed(`wrangler 4\n${encodeFeed(json)}\n`).json).toBe(json);
  });
  it("값이 없거나 비어 있으면 빌드를 멈춘다", () => {
    expect(() => decodeFeed("Value not found")).toThrow("계산 결과가 없습니다");
    expect(() => decodeFeed(encodeFeed('{"asOfWeek":null,"reports":[]}'))).toThrow("비어 있습니다");
  });
});
