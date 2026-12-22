/** `npm run build` 직전에 자동 실행. Cloudflare 자동 빌드(WORKERS_CI=1)에서만 KV 의 계산 결과를 받는다. PC에서는 방금 계산한 파일을 쓴다. */
import { pullFeed } from "./feedStore";

if (process.env.WORKERS_CI === "1") {
  try { pullFeed(); } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
