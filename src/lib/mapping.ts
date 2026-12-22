/** 카테고리 매핑 (data/category_mapping.csv, 요구사항 4장). 저장소에 공개되는 수동 매핑이다. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseCsv } from "./csv";

export type MatchQuality = "exact" | "partial" | "proxy";

export interface CategoryMap {
  genrankKey: string;
  genrankName: string;
  naverCids: string[];
  naverKeywords: string[];
  matchQuality: MatchQuality;
  /** category: 분야 코드 추이 API (cid 최대 3개) · keywords: naverCids[0] 분야 안의 키워드 클릭 추이 API */
  naverMode: "category" | "keywords";
  note: string;
}

/** 카테고리 안의 세부 품목 (data/sub_items.csv). 수요만 따로 재고, 판정은 내리지 않는다. */
export interface SubItem { genrankKey: string; label: string; naverCid: string; keyword: string; questionSlugs: string[] }

export function loadSubItems(file = path.resolve("data/sub_items.csv")): SubItem[] {
  return parseCsv(readFileSync(file, "utf8")).map((r) => ({
    genrankKey: r.genrank_key, label: r.label, naverCid: r.naver_cid, keyword: r.naver_keyword,
    questionSlugs: r.question_slugs.split(";").map((s) => s.trim()).filter(Boolean),
  }));
}

export function loadMapping(file = path.resolve("data/category_mapping.csv")): CategoryMap[] {
  return parseCsv(readFileSync(file, "utf8")).map((r) => ({
    genrankKey: r.genrank_key,
    genrankName: r.genrank_name,
    naverCids: r.naver_cid.split(";").map((s) => s.trim()).filter(Boolean),
    naverKeywords: r.naver_keywords.split(";").map((s) => s.trim()).filter(Boolean),
    matchQuality: r.match_quality as MatchQuality,
    naverMode: (r.naver_mode || (r.match_quality === "proxy" ? "keywords" : "category")) as CategoryMap["naverMode"],
    note: r.note,
  })).filter((m) => m.genrankKey && m.genrankKey !== "TBD");
}
