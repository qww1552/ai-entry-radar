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

async function collect() {
  const mapping = loadMapping();
  const client = new GenRankClient({ reserve: Number(process.env.GENRANK_QUOTA_RESERVE ?? 5) });
  const r = await collectGenrank(client, mapping, {
    targetWeek: process.env.TARGET_WEEK || undefined,
    fromWeek: process.env.FROM_WEEK || undefined,
  });
  console.log(`GenRank: API ${r.fetched}회, 캐시 ${r.cached}회${r.stoppedByQuota ? " (한도로 중단, 내일 이어서)" : ""}`);
  const { collectNaver } = await import("./collectNaver");
  await collectNaver(mapping, r.targetWeek);
  return r;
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
