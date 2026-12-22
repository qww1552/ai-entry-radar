/**
 * GenRank 수집 (요구사항 7.2-1). 매핑된 카테고리만 받는다.
 *
 * 브랜드 집중도는 주차별 "전체 답변"이 있어야 정확하다 (matrix 상위 50이나 history 상위 10은 롱테일을 빠뜨려
 * 집중도를 과대 추정한다, docs/api-findings.md D2). 그래서 질문 × 주차마다 /questions/{slug}/results?week= 를
 * 한 번씩 받아 저장한다. 지난 주차 응답은 바뀌지 않으므로 캐시에 있으면 다시 부르지 않는다.
 * 최신 주차부터 거꾸로 받아서, 한도가 중간에 떨어져도 최근 4주가 먼저 채워진다.
 */
import type { CategoryMap } from "@/lib/mapping";
import { FIRST_WEEKLY_WEEK, weeksBetween } from "@/lib/weeks";
import { GenRankClient, QuotaReached } from "./genrank";

export interface CategoryQuestion {
  slug: string;
  text: string;
  status: "active" | "retired";
  retired_at: string | null;
  first_measured_week: string | null;
  weeks_measured: number | null;
}

/** 질문이 그 주에 측정됐을 가능성이 있는가 (첫 측정 주 ~ 은퇴 시점) */
export function measuredIn(q: CategoryQuestion, week: string): boolean {
  if (q.first_measured_week && week < q.first_measured_week) return false;
  if (q.retired_at && week > q.retired_at.slice(0, 10)) return false;
  return true;
}

export async function latestCompletedWeek(client: GenRankClient): Promise<string> {
  const runs = await client.get<any>("/runs", { weeks: 4 }, { refresh: true, cacheTag: new Date().toISOString().slice(0, 13) });
  const done = (runs.body.runs as any[])
    .filter((r) => r.scope === "national" && r.status === "completed" && (r.language === "ko" || r.language === null))
    .map((r) => r.week_start as string)
    .sort();
  const w = done.at(-1);
  if (!w) throw new Error("완료된 국내 주간 측정이 없습니다 (/runs)");
  return w;
}

export interface CollectResult { targetWeek: string; questionWeeks: number; fetched: number; cached: number; stoppedByQuota: boolean }

export async function collectGenrank(client: GenRankClient, mapping: CategoryMap[], opts: { targetWeek?: string; fromWeek?: string; log?: (m: string) => void } = {}): Promise<CollectResult> {
  const log = opts.log ?? console.log;
  const targetWeek = opts.targetWeek ?? await latestCompletedWeek(client);
  const weeks = weeksBetween(opts.fromWeek ?? FIRST_WEEKLY_WEEK, targetWeek).reverse();
  log(`GenRank 수집: 대상 주차 ${targetWeek}, ${weeks.length}주 (${weeks.at(-1)} ~)`);
  const before = { calls: client.stats.calls, hits: client.stats.cacheHits };
  let questionWeeks = 0;
  try {
    // 패널·방법론은 주차마다 한 번 (가중치와 은퇴 서비스 확인용)
    await client.get("/models", {}, { cacheTag: targetWeek });
    await client.get("/methodology", {}, { cacheTag: targetWeek });

    const questionsByCat = new Map<string, CategoryQuestion[]>();
    for (const m of mapping) {
      await client.get(`/categories/${m.genrankKey}`, {}, { cacheTag: targetWeek });
      const qs = await client.get<any>(`/categories/${m.genrankKey}/questions`, { limit: 200 }, { cacheTag: targetWeek });
      questionsByCat.set(m.genrankKey, qs.body.questions as CategoryQuestion[]);
    }

    const seen = new Set<string>();
    for (const week of weeks) {
      const slugs: string[] = [];
      for (const m of mapping) {
        for (const q of questionsByCat.get(m.genrankKey) ?? []) {
          if (!measuredIn(q, week) || seen.has(`${q.slug}@${week}`)) continue;
          seen.add(`${q.slug}@${week}`);
          slugs.push(q.slug);
        }
      }
      // 질문 결과 응답은 몇 초씩 걸려서 동시에 몇 개를 띄운다. 시작 간격은 클라이언트가 분당 한도에 맞춘다.
      await pool(slugs, Number(process.env.GENRANK_CONCURRENCY ?? 4), (slug) =>
        client.ensure(`/questions/${encodeURIComponent(slug)}/results`, { week }, { acceptStatus: [404] }));
      const n = slugs.length;
      questionWeeks += n;
      log(`  ${week}: 질문 ${n}개 (누적 API ${client.stats.calls - before.calls}회, 캐시 ${client.stats.cacheHits - before.hits}회, 오늘 남은 한도 ${client.stats.quotaRemaining ?? "?"})`);
    }
  } catch (err) {
    if (err instanceof QuotaReached) {
      log(`  ${err.message}`);
      return { targetWeek, questionWeeks, fetched: client.stats.calls - before.calls, cached: client.stats.cacheHits - before.hits, stoppedByQuota: true };
    }
    throw err;
  }
  return { targetWeek, questionWeeks, fetched: client.stats.calls - before.calls, cached: client.stats.cacheHits - before.hits, stoppedByQuota: false };
}

/** 간단한 작업 풀. 하나라도 실패하면 나머지를 시작하지 않고 그 오류를 던진다. */
export async function pool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<unknown>): Promise<void> {
  let i = 0;
  let failed: unknown = null;
  const worker = async () => {
    while (failed === null && i < items.length) {
      const item = items[i++];
      try { await fn(item); } catch (err) { failed ??= err; }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  if (failed !== null) throw failed;
}
