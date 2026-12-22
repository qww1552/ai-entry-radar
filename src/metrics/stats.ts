/** 통계 도우미. 부트스트랩은 시드를 고정해 같은 원본이면 같은 결과가 나온다 (요구사항 10). */

/** mulberry32: 작고 빠른 결정적 난수 생성기 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 문자열 → 32비트 해시 (카테고리마다 다른 시드를 결정적으로 만들 때) */
export function hashSeed(base: number, s: string): number {
  let h = base >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** 최소제곱 기울기. 점이 2개 미만이면 null. */
export function olsSlope(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 2 || ys.length !== n) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  return sxx === 0 ? null : sxy / sxx;
}

/** 정렬된 값에서 분위수 (선형 보간) */
export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function percentileCi(values: number[], level: number): [number, number] {
  const s = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const a = (1 - level) / 2;
  return [quantile(s, a), quantile(s, 1 - a)];
}

/** 층화 재표본: 각 층(주차) 안에서 같은 개수만큼 복원추출 */
export function resampleStrata<T>(strata: T[][], rand: () => number): T[][] {
  return strata.map((items) => {
    const out: T[] = new Array(items.length);
    for (let i = 0; i < items.length; i++) out[i] = items[Math.floor(rand() * items.length)];
    return out;
  });
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

/** OS·ICU 와 무관한 문자열 비교 (코드 포인트 순). 정렬 결과가 PC마다 달라지지 않게 한다. */
export const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
