/**
 * 빌드 시점 데이터 로더. 배치가 계산한 data/derived/feed.json 만 읽는다.
 * 방문자 요청 경로에는 DB도 외부 API 호출도 없다. 파일이 없으면 화면은 "데이터 없음" 상태를 보여준다.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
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

let cache: FeedData | null = null;

export async function loadFeed(): Promise<FeedData> {
  cache ??= load();
  return cache;
}

function load(): FeedData {
  const empty: FeedData = { asOfWeek: null, reports: [], stale: false, error: null, verdictHistory: {} };
  const file = path.resolve("data/derived/feed.json");
  if (!existsSync(file)) {
    // 자동 배포에서 데이터 없는 사이트가 올라가지 않게 빌드를 멈춘다
    if (process.env.WORKERS_CI === "1") throw new Error("data/derived/feed.json 이 없습니다. 빌드 명령이 `npm run build` 인지 확인하세요.");
    return empty;
  }
  try {
    const feed = JSON.parse(readFileSync(file, "utf8")) as { asOfWeek: string; reports: CategoryReport[]; verdictHistory: FeedData["verdictHistory"] };
    const order: Record<Verdict, number> = { open: 0, closing: 1, cooling: 2, locked: 3, hold: 4 };
    const reports = [...feed.reports].sort((a, b) => order[a.verdict] - order[b.verdict] || a.name.localeCompare(b.name, "ko"));
    // GenRank 주차는 일요일 시작, 배치는 다음 날 이후 실행. 기준 주차 + 14일이 지났으면 한 주를 건너뛴 것.
    const ageDays = (Date.now() - Date.parse(`${feed.asOfWeek}T00:00:00+09:00`)) / 86400000;
    return { asOfWeek: feed.asOfWeek, reports, stale: ageDays > 14, error: null, verdictHistory: feed.verdictHistory };
  } catch (err) {
    if (process.env.WORKERS_CI === "1") throw err;
    return { ...empty, error: "계산 결과 파일을 읽지 못했습니다" };
  }
}
