/**
 * 주간 배치 진입점 (요구사항 7.2). 로컬에서 실행한다.
 *
 *   npm run batch -- collect   GenRank·네이버 수집 → 원본 캐시 (RAW_DIR)
 *   npm run batch -- sync      원본 캐시 → DB raw_responses
 *   npm run batch -- compute   DB 원본 → 지표 → 판정 → 파생 테이블
 *   npm run batch -- all       위 세 단계 (npm run batch:weekly)
 *
 * collect 는 이미 받은 응답을 다시 부르지 않으므로, 한도에 걸려 멈추면 다음 날 같은 명령으로 이어서 받는다.
 */
import "dotenv/config";
import { loadMapping } from "@/lib/mapping";
import { GenRankClient } from "./genrank";
import { collectGenrank } from "./collectGenrank";
import { requestKey } from "./sync";

async function collect() {
  const mapping = loadMapping();
  const known = await knownRequestKeys();
  const client = new GenRankClient({
    reserve: Number(process.env.GENRANK_QUOTA_RESERVE ?? 5),
    known: (source, endpoint, params) => known.has(requestKey({ source: source as "genrank", endpoint, params })),
  });
  const r = await collectGenrank(client, mapping, {
    targetWeek: process.env.TARGET_WEEK || undefined,
    fromWeek: process.env.FROM_WEEK || undefined,
  });
  console.log(`GenRank: API ${r.fetched}회, 캐시 ${r.cached}회${r.stoppedByQuota ? " (한도로 중단, 내일 이어서)" : ""}`);
  const { collectNaver } = await import("./collectNaver");
  await collectNaver(mapping, r.targetWeek);
  return r;
}

/** DB에 이미 저장된 원본 요청 키. DB가 없으면 빈 집합 (로컬 캐시만 사용). */
async function knownRequestKeys(): Promise<Set<string>> {
  if (!process.env.DATABASE_URL) return new Set();
  const { getDb } = await import("@/db/client");
  const { sql, close } = getDb();
  try {
    return new Set((await sql<{ k: string }[]>`select request_key as k from raw_responses`).map((r) => r.k));
  } catch {
    return new Set(); // 마이그레이션 전
  } finally {
    await close();
  }
}

async function main() {
  const cmd = process.argv[2] ?? "all";
  if (cmd === "collect" || cmd === "all") await collect();
  if (cmd === "sync" || cmd === "all") {
    const { syncRaw } = await import("./sync");
    await syncRaw();
  }
  if (cmd === "compute" || cmd === "all") {
    const { computeAll } = await import("./compute");
    await computeAll();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
