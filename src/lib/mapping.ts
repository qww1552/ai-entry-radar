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
  note: string;
}

export function loadMapping(file = path.resolve("data/category_mapping.csv")): CategoryMap[] {
  return parseCsv(readFileSync(file, "utf8")).map((r) => ({
    genrankKey: r.genrank_key,
    genrankName: r.genrank_name,
    naverCids: r.naver_cid.split(";").map((s) => s.trim()).filter(Boolean),
    naverKeywords: r.naver_keywords.split(";").map((s) => s.trim()).filter(Boolean),
    matchQuality: r.match_quality as MatchQuality,
    note: r.note,
  })).filter((m) => m.genrankKey && m.genrankKey !== "TBD");
}
