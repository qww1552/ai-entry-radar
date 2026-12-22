/**
 * 주간 배치 진입점 (요구사항 7.2). 로컬 PC에서 실행한다.
 *
 *   npm run batch -- collect   GenRank·네이버 수집 → 원본 캐시 (RAW_DIR)
 *   npm run batch -- compute   원본 캐시 → 지표 → 판정 → data/derived/feed.json
 *   npm run batch -- publish   compute 후, 새 원본 → R2 + D1 raw_index, 계산 결과 → D1 파생 테이블
 *   npm run batch -- push-feed 지금 있는 data/derived/feed.json 을 자동 배포용으로 KV 에 올리기 (publish 에 포함됨)
 *   npm run batch -- restore   (새 PC에서) R2 의 원본을 RAW_DIR 로 내려받기
 *   npm run batch -- all       collect → compute → publish   (npm run batch:weekly)
 *
 * collect 는 이미 받은 응답을 다시 부르지 않으므로, 한도에 걸려 멈추면 다음 날 같은 명령으로 이어서 받는다.
 * 새 PC에서는 먼저 restore 로 지난 원본을 받아 두면 지난 주차를 API로 다시 받지 않는다.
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
  const known = ["collect", "compute", "publish", "push-feed", "restore", "all"];
  if (!known.includes(cmd)) throw new Error(`알 수 없는 명령: ${cmd} (${known.join(", ")})`);
  if (cmd === "restore") {
    const { restoreRaw } = await import("./publish");
    return restoreRaw();
  }
  if (cmd === "push-feed") {
    const { pushFeed } = await import("./feedStore");
    return pushFeed();
  }
  if (cmd === "collect" || cmd === "all") await collect();
  if (cmd === "collect") return;
  const { computeAll } = await import("./compute");
  const feed = await computeAll();
  if (cmd === "publish" || cmd === "all") {
    const { publishRaw, publishDerived } = await import("./publish");
    await publishRaw();
    publishDerived(feed);
    const { pushFeed } = await import("./feedStore");
    pushFeed();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
