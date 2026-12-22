/** 페이지별 공유 그림. 정적 빌드에서 /og/{이름}.png 파일로 남는다. */
import type { APIRoute } from "astro";
import { loadFeed } from "@/data/load";
import { categoryImage, siteImage } from "@/lib/og";

const SITE_PAGES: Record<string, string[]> = {
  home: ["수요는 느는데, AI 답변에", "아직 강자가 없는 카테고리"],
  methodology: ["판정은 이렇게 계산해요", "공식, 기준, 한계"],
};

export async function getStaticPaths() {
  const feed = await loadFeed();
  return [...Object.keys(SITE_PAGES), ...feed.reports.map((r) => r.key)].map((name) => ({ params: { name } }));
}

export const GET: APIRoute = async ({ params }) => {
  const feed = await loadFeed();
  const report = feed.reports.find((r) => r.key === params.name);
  const png = report ? categoryImage(report) : siteImage(SITE_PAGES[params.name!], feed.reports, feed.asOfWeek);
  return new Response(png, { headers: { "Content-Type": "image/png" } });
};
