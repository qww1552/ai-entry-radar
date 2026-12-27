/**
 * GenRank.com 공개 페이지 주소. 화면의 데이터 옆에서 그 데이터가 나온 원본 페이지로 잇는다.
 * 주소 형식은 2026-12-22 에 GenRank.com 에서 확인했다 (c = 카테고리, q = 질문, e = 브랜드·제품).
 */
import type { CategoryReport } from "@/metrics/report";

export const GENRANK_HOME = "https://www.genrank.com/ko-kr";
const page = (type: "c" | "q" | "e", id: string) => `${GENRANK_HOME}/${type}/${encodeURIComponent(id)}`;

export const genrankCategoryUrl = (key: string) => page("c", key);
export const genrankQuestionUrl = (slug: string) => page("q", slug);
export const genrankEntityUrl = (slug: string) => page("e", slug);

/** 브랜드 이름에 붙일 원본 페이지 (브랜드 페이지가 없으면 대표 제품 페이지라, 이름을 title 로 알린다) */
export function brandLink(r: Pick<CategoryReport, "brandPages">, brand: string | null): { href: string; title: string } | null {
  const p = brand ? r.brandPages?.[brand] : undefined;
  return p ? { href: genrankEntityUrl(p.slug), title: `GenRank.com의 ${p.name} 페이지` } : null;
}
