import { expect, it } from "vitest";
import { usedChars } from "./webfont";

it("화면에 나온 글자와 기본 영문·숫자만 모은다", () => {
  const s = usedChars(["<p>빈자리 −9.5%</p>", "<b>빈</b>\n"]);
  for (const c of "빈자리−%zZ0 ") expect(s).toContain(c);
  expect(s).not.toContain("\n");
  expect([...s].filter((c) => c === "빈")).toHaveLength(1);
});
