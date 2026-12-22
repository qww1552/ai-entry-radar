// 완전 정적 출력. 사용자 요청 경로에 서버도, 외부 API 호출도 없다.
// 빌드는 로컬 주간 배치(npm run weekly) 직후와 main 머지 때(Cloudflare 자동 빌드) 돌고, 계산 결과 파일만 읽는다.
import { defineConfig } from "astro/config";

export default defineConfig({
  output: "static",
  // 지도는 첫 화면으로 합쳤다. 예전 주소로 들어온 사람을 옮긴다
  redirects: { "/map": "/" },
  // 공유 그림과 조사 메모에 들어가는 절대 주소
  site: process.env.SITE_URL || "https://ai-entry-radar.qww1552.workers.dev",
  // 공유 그림을 그리는 네이티브 모듈은 번들하지 않고 빌드 때 그대로 불러온다
  vite: { ssr: { external: ["@resvg/resvg-js"] } },
});
