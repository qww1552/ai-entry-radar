/**
 * 공유 그림 (og:image, 1200×630 PNG). 빌드할 때 페이지마다 한 장씩 만든다.
 * 판정의 근거인 "실효 브랜드 수 구간이 기준의 어느 쪽에 있나"를 눈금자로 그린다.
 */
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type { CategoryReport } from "@/metrics/report";
import { VERDICT_LABEL, type Verdict } from "@/metrics/verdict";
import { num, signedPct } from "./format";
import { SITE_NAME } from "./view";

const W = 1200, H = 630, L = 72, R = W - 72;
const INK = "#FFFFFF", SUB = "#A9C3BA", LINE = "#2C5148", DEEP = "#0B2B25", MINT = "#5FF0B4";
const COLOR: Record<Verdict, string> = { open: MINT, closing: "#FFC27A", cooling: "#9CC6E2", locked: "#F29478", hold: "#C9D6D1" };
const FONTS = ["Pretendard-Bold.otf", "Pretendard-Medium.otf"].map((f) => path.resolve("assets/fonts", f));

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const text = (x: number, y: number, size: number, s: string, o: { fill?: string; bold?: boolean; anchor?: "start" | "middle" | "end" } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${o.bold ? 700 : 500}" fill="${o.fill ?? INK}" text-anchor="${o.anchor ?? "start"}">${esc(s)}</text>`;

/** 한글은 글자 크기만큼, 나머지는 그 절반 남짓으로 어림한 폭 */
export const approxWidth = (s: string, size: number) => [...s].reduce((w, c) => w + (/[가-힣]/.test(c) ? 0.9 : 0.55) * size, 0);
const fit = (s: string, max: number, size: number) => Math.min(size, Math.floor((size * max) / approxWidth(s, size)));

function render(body: string, week: string | null): Uint8Array<ArrayBuffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Pretendard">
<rect width="${W}" height="${H}" fill="${DEEP}"/>
<g transform="translate(${L} 62) scale(1.5)"><rect x="2" y="2" width="22" height="22" rx="4" fill="none" stroke="${MINT}" stroke-width="2.5"/><path d="M13 2V24M2 13H24" stroke="${MINT}" stroke-width="2"/><rect x="14" y="3" width="9" height="9" fill="${MINT}"/></g>
${text(L + 54, 92, 30, SITE_NAME, { bold: true })}
${week ? text(R, 92, 26, `${week} 주`, { fill: SUB, anchor: "end" }) : ""}
${body}
<line x1="${L}" x2="${R}" y1="552" y2="552" stroke="${LINE}" stroke-width="2"/>
${text(L, 594, 24, "출처: GenRank.com · 네이버 데이터랩", { fill: SUB })}
${text(R, 594, 24, "AI 노출은 판매·품질 순위가 아니에요", { fill: SUB, anchor: "end" })}
</svg>`;
  const png = new Resvg(svg, { font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: "Pretendard" } }).render().asPng();
  return new Uint8Array(png);
}

export function categoryImage(r: CategoryReport): Uint8Array<ArrayBuffer> {
  const { eff, ci } = r.level.weighted, th = r.thresholds.effBrandsOpenMin, color = COLOR[r.verdict];
  const growth = r.demand.metrics.sufficient ? signedPct(r.demand.metrics.growth8w, 1) : "데이터 부족";
  let scale = "";
  if (eff !== null && ci) {
    const max = Math.max(60, Math.ceil(ci[1] / 10) * 10), y = 450;
    const sx = (v: number) => L + (v / max) * (R - L);
    scale = `<line x1="${L}" x2="${R}" y1="${y}" y2="${y}" stroke="${LINE}" stroke-width="4"/>
<line x1="${sx(ci[0])}" x2="${sx(ci[1])}" y1="${y}" y2="${y}" stroke="${color}" stroke-width="26"/>
<circle cx="${sx(eff)}" cy="${y}" r="8" fill="${DEEP}"/>
<line x1="${sx(th)}" x2="${sx(th)}" y1="${y - 36}" y2="${y + 36}" stroke="${INK}" stroke-width="3"/>
${text(sx(th), y + 66, 22, `기준 ${th}개`, { anchor: "middle" })}
${text(L, y + 66, 22, "소수 브랜드에 모임", { fill: SUB })}${text(R, y + 66, 22, "여러 브랜드로 퍼짐", { fill: SUB, anchor: "end" })}`;
  }
  return render(`${text(L, 208, fit(r.name, R - L, 68), r.name, { bold: true })}
${text(L, 282, 48, VERDICT_LABEL[r.verdict], { bold: true, fill: color })}
${text(L, 366, 30, `AI가 언급한 브랜드 ${num(eff)}개`, { bold: true })}
${text(R, 366, 30, `쇼핑 클릭 8주 ${growth}`, { bold: true, anchor: "end" })}
${scale}`, r.asOfWeek);
}

export function siteImage(lines: string[], reports: CategoryReport[], week: string | null): Uint8Array<ArrayBuffer> {
  const size = Math.min(...lines.map((l) => fit(l, R - L, 64)));
  const order: Verdict[] = ["open", "closing", "cooling", "locked", "hold"];
  const counts = reports.length === 0 ? "" : order.map((v, i) => {
    const x = L + (i * (R - L)) / order.length;
    return text(x, 450, 64, String(reports.filter((r) => r.verdict === v).length), { bold: true, fill: COLOR[v] }) + text(x, 494, 26, VERDICT_LABEL[v]);
  }).join("\n");
  return render(lines.map((l, i) => text(L, 206 + i * 84, size, l, { bold: true })).join("\n") + counts, week);
}
