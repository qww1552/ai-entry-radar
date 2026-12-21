/**
 * 빌드 시점 데이터 로더. DB의 파생 테이블(judgments)만 읽는다. 사용자 요청 경로에는 DB도 API도 없다.
 * DATABASE_URL 이 없거나 데이터가 비어 있으면 빈 결과를 돌려주고, 화면은 "데이터 없음" 상태를 보여준다.
 */
import { readEnv } from "@/lib/env";
import type { CategoryReport } from "@/metrics/report";
import type { Verdict } from "@/metrics/verdict";

export interface FeedData {
  asOfWeek: string | null;
  reports: CategoryReport[];
  /** 기준 주차가 오래됐으면 true (이번 주 배치 미실행) */
  stale: boolean;
  error: string | null;
  verdictHistory: Record<string, { asOfWeek: string; verdict: Verdict }[]>;
}

let cache: Promise<FeedData> | null = null;

export function loadFeed(): Promise<FeedData> {
  cache ??= load();
  return cache;
}

async function load(): Promise<FeedData> {
  const empty: FeedData = { asOfWeek: null, reports: [], stale: false, error: null, verdictHistory: {} };
  if (!readEnv("DATABASE_URL")) return empty;
  const { getDb } = await import("@/db/client");
  const { sql, close } = getDb();
  try {
    const latest = await sql<{ w: string | null }[]>`select max(as_of_week)::text as w from judgments where report is not null`;
    const asOfWeek = latest[0]?.w ?? null;
    if (!asOfWeek) return empty;
    const rows = await sql<{ report: CategoryReport }[]>`select report from judgments where as_of_week = ${asOfWeek} and report is not null`;
    const hist = await sql<{ genrank_key: string; as_of_week: string; verdict: Verdict }[]>`select genrank_key, as_of_week::text, verdict from judgments order by as_of_week`;
    const verdictHistory: FeedData["verdictHistory"] = {};
    for (const h of hist) (verdictHistory[h.genrank_key] ??= []).push({ asOfWeek: h.as_of_week, verdict: h.verdict });
    const order: Record<Verdict, number> = { open: 0, closing: 1, cooling: 2, locked: 3, hold: 4 };
    const reports = rows.map((r) => r.report).sort((a, b) => order[a.verdict] - order[b.verdict] || a.name.localeCompare(b.name, "ko"));
    // GenRank 주차는 일요일 시작, 배치는 다음 날 이후 실행. 기준 주차 + 14일이 지났으면 한 주를 건너뛴 것.
    const ageDays = (Date.now() - Date.parse(`${asOfWeek}T00:00:00+09:00`)) / 86400000;
    return { asOfWeek, reports, stale: ageDays > 14, error: null, verdictHistory };
  } catch (err) {
    return { ...empty, error: (err as Error).message };
  } finally {
    await close();
  }
}
