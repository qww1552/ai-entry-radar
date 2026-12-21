/** 주차 계산. GenRank 주차는 일요일 00:00 KST 시작, 네이버 쇼핑인사이트 주간 값은 월요일 시작이다. */

/** 국내 주간 인덱스(방법론 4.0)가 시작된 주. 그 전(3.x 월간)과는 비교할 수 없다. */
export const FIRST_WEEKLY_WEEK = "2026-10-25";

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** from 부터 to 까지(양끝 포함) 일요일 주차 목록, 오래된 순 */
export function weeksBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let w = from; w <= to; w = addDays(w, 7)) out.push(w);
  return out;
}

/** 네이버 월요일 주차 → 그 전날 시작하는 GenRank 일요일 주차 */
export function naverWeekToGenrankWeek(mondayIso: string): string {
  return addDays(mondayIso, -1);
}
