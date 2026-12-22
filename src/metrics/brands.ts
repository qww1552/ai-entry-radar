/**
 * GenRank 엔티티 → 브랜드 롤업.
 *
 * GenRank 엔티티에는 제품("로보락 S10 MaxV Ultra")과 브랜드("로보락")가 섞여 있고 브랜드 상위 관계가 없다.
 * 집중도를 브랜드 단위로 보기 위해 이 서비스가 직접 묶는다 (공개 파일 두 개, 결정적 규칙):
 *   1. data/entity_overrides.csv 에 정확히 같은 이름이 있으면 그 브랜드 (빈 칸 = 브랜드 아님, 집계 제외)
 *   2. data/brand_aliases.csv 의 별칭이 엔티티 이름의 앞부분과 일치하면 그 브랜드 (대소문자 무시, 가장 긴 별칭 우선)
 *   3. 둘 다 없으면 이름의 첫 단어 (method = first_token, 검토 목록에 올린다)
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { parseCsv } from "@/lib/csv";

export type BrandMethod = "override" | "alias" | "first_token" | "not_brand";

export interface BrandResolver {
  resolve(entityName: string): { brand: string; method: BrandMethod };
  /** 이름이 제품이 아니라 브랜드 자체인가 (별칭과 통째로 일치) */
  isBrandName(entityName: string): boolean;
}

export function normName(s: string): string {
  return s.replace(/[’‘]/g, "'").toLowerCase().replace(/\s+/g, " ").trimStart();
}

export function firstToken(name: string): string {
  const base = name.replace(/\(.*?\)/g, "").trim();
  const tok = base ? base.split(/[\s/]+/)[0] : name;
  return tok.replace(/^[\s\-·,]+|[\s\-·,]+$/g, "");
}

export function makeResolver(aliasRows: { brand: string; aliases: string }[], overrideRows: { entity_name: string; brand: string }[]): BrandResolver {
  const aliases: [string, string][] = [];
  for (const r of aliasRows) {
    for (const a of (r.aliases ?? "").split("|")) if (a.trim()) aliases.push([normName(a.trim()), r.brand]);
    aliases.push([normName(r.brand), r.brand]);
  }
  aliases.sort((a, b) => b[0].length - a[0].length);
  const overrides = new Map(overrideRows.map((r) => [r.entity_name, r.brand]));
  const cache = new Map<string, { brand: string; method: BrandMethod }>();
  const aliasNames = new Set(aliases.map(([a]) => a));
  return {
    isBrandName: (name) => aliasNames.has(normName(name).trim()),
    resolve(name: string) {
      const hit = cache.get(name);
      if (hit) return hit;
      let out: { brand: string; method: BrandMethod };
      if (overrides.has(name)) {
        const b = overrides.get(name)!;
        out = b ? { brand: b, method: "override" } : { brand: "", method: "not_brand" };
      } else {
        const n = normName(name);
        const a = aliases.find(([alias]) => n.startsWith(alias));
        out = a ? { brand: a[1], method: "alias" } : { brand: firstToken(name), method: "first_token" };
      }
      cache.set(name, out);
      return out;
    },
  };
}

export function loadResolver(dataDir = path.resolve("data")): BrandResolver {
  const aliases = parseCsv(readFileSync(path.join(dataDir, "brand_aliases.csv"), "utf8")) as any[];
  const of = path.join(dataDir, "entity_overrides.csv");
  const overrides = existsSync(of) ? (parseCsv(readFileSync(of, "utf8")) as any[]) : [];
  return makeResolver(aliases, overrides);
}
