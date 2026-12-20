/**
 * AI 노출 집중도 지표 (요구사항 5.1). 모두 원시 언급 건수에서 계산한다.
 * 이 값들은 GenRank.com 발표가 아니라 이 서비스가 GenRank 데이터로 계산한 값이다.
 */

export type MentionCounts = ReadonlyMap<string, number>;

/** 브랜드별 언급 점유율. 전체 언급이 0이면 빈 Map. */
export function shares(counts: MentionCounts): Map<string, number> {
  let total = 0;
  for (const c of counts.values()) {
    if (c < 0 || !Number.isFinite(c)) throw new RangeError(`잘못된 언급 수: ${c}`);
    total += c;
  }
  const out = new Map<string, number>();
  if (total === 0) return out;
  for (const [k, c] of counts) if (c > 0) out.set(k, c / total);
  return out;
}

/** HHI = Σ share² (0~1). 데이터가 없으면 null. */
export function hhi(counts: MentionCounts): number | null {
  const s = shares(counts);
  if (s.size === 0) return null;
  let sum = 0;
  for (const v of s.values()) sum += v * v;
  return sum;
}

/** 실효 브랜드 수 = 1 / HHI */
export function effectiveBrands(counts: MentionCounts): number | null {
  const h = hhi(counts);
  return h === null ? null : 1 / h;
}

/** 상위 n개 점유율 합 (기본 CR3) */
export function concentrationRatio(counts: MentionCounts, n = 3): number | null {
  const s = shares(counts);
  if (s.size === 0) return null;
  return [...s.values()].sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0);
}
