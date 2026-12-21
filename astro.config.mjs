// 완전 정적 출력. 사용자 요청 경로에 서버도, 외부 API 호출도 없다.
// 빌드는 로컬 주간 배치(npm run weekly) 직후에 돌고, DB의 파생 테이블만 읽는다.
import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  site: process.env.SITE_URL,
});
