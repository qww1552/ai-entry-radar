import type { Verdict } from "@/metrics/verdict";

export const pct = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined || !Number.isFinite(v) ? "–" : `${(v * 100).toFixed(digits)}%`;
export const signedPct = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined || !Number.isFinite(v) ? "–" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(digits)}%`;
export const num = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toFixed(digits);
export const shortWeek = (w: string) => `${Number(w.slice(5, 7))}/${Number(w.slice(8, 10))}`;

export const VERDICT_ICON: Record<Verdict, string> = { open: "●", closing: "◐", cooling: "○", locked: "■", hold: "⏸" };

export const CITATION_LABEL: Record<string, string> = {
  portal: "포털", social: "소셜", community: "커뮤니티", directory: "디렉터리", shopping: "쇼핑몰",
  media: "언론·매체", reference: "참고자료", public: "공공기관", other: "기타", unclassified: "미분류",
};

export const MATCH_LABEL = { exact: "정확", partial: "부분", proxy: "대리(키워드)" } as const;
