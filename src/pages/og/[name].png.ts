/** 페이지별 공유 그림. 정적 빌드에서 /og/{이름}.png 파일로 남는다. */
import type { APIRoute } from "astro";
import { loadFeed } from "@/data/load";
import { categoryImage, siteImage } from "@/lib/og";

const SITE_PAGES: Record<string, string[]> = {
  home: ["이 카테고리, AI 채널의", "브랜드 구도는 아직 열려 있을까?"],
  map: ["수요가 느는 카테고리,", "AI 답변이 퍼진 카테고리"],
  methodology: ["판정은 이렇게 계산합니다:", "공식, 기준, 한계"],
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
