/**
 * 빌드 결과에 실제로 나온 글자만 담은 글꼴을 굵기마다 한 파일로 만든다.
 * 한글 글꼴을 글자 묶음 수십 개로 나눠 받으면, 화면을 옮길 때마다 글꼴이 조각조각 바뀌어 글이 위아래로 흔들린다.
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import subsetFont from "subset-font";

const WEIGHTS = [{ weight: 400, file: "IBMPlexSansKR-Regular.ttf" }, { weight: 600, file: "IBMPlexSansKR-SemiBold.ttf" }];
/** 글꼴이 늦게 와도 줄 높이가 같도록, 대신 쓰는 시스템 글꼴의 위아래 크기를 IBM Plex Sans KR 에 맞춘다 */
const FALLBACK = [
  { weight: 400, local: ["Malgun Gothic", "MalgunGothic", "Apple SD Gothic Neo", "AppleSDGothicNeo-Regular", "Noto Sans CJK KR", "Noto Sans KR"] },
  { weight: 600, local: ["Malgun Gothic Bold", "MalgunGothicBold", "AppleSDGothicNeo-SemiBold", "Noto Sans CJK KR Bold", "Noto Sans KR Bold"] },
].map(({ weight, local }) => `@font-face{font-family:"Plex Fallback";font-weight:${weight};src:${local.map((n) => `local("${n}")`).join(",")};ascent-override:108.5%;descent-override:41.5%;line-gap-override:0%}`).join("");

export function usedChars(html: string[]): string {
  const set = new Set<string>();
  // 검색창에 치는 영문·숫자와 스크립트가 바꿔 넣는 글자까지 담으려고 태그를 떼지 않고 센다
  for (const h of html) for (const c of h) if (c >= " ") set.add(c);
  for (let i = 32; i < 127; i++) set.add(String.fromCharCode(i));
  return [...set].sort().join("");
}

export default function webfont(): AstroIntegration {
  return {
    name: "webfont",
    hooks: {
      "astro:config:setup": ({ command, injectScript }) => {
        if (command === "dev") injectScript("page-ssr", 'import "@fontsource/ibm-plex-sans-kr/400.css"; import "@fontsource/ibm-plex-sans-kr/600.css";');
      },
      "astro:build:done": async ({ dir }) => {
        const root = fileURLToPath(dir);
        const pages = (await readdir(root, { recursive: true })).filter((f) => f.endsWith(".html")).map((f) => path.join(root, f));
        const html = await Promise.all(pages.map((p) => readFile(p, "utf8")));
        const text = usedChars(html);
        await mkdir(path.join(root, "_astro"), { recursive: true });
        const fonts = await Promise.all(WEIGHTS.map(async ({ weight, file }) => {
          const data = await subsetFont(await readFile(path.resolve("assets/fonts", file)), text, { targetFormat: "woff2" });
          const url = `/_astro/plex-${weight}.${createHash("sha256").update(data).digest("hex").slice(0, 10)}.woff2`;
          await writeFile(path.join(root, url), data);
          return { weight, url };
        }));
        const head = fonts.map((f) => `<link rel="preload" href="${f.url}" as="font" type="font/woff2" crossorigin>`).join("")
          + `<style>${fonts.map((f) => `@font-face{font-family:"IBM Plex Sans KR";font-weight:${f.weight};font-display:swap;src:url(${f.url}) format("woff2")}`).join("")}${FALLBACK}</style>`;
        await Promise.all(pages.map((p, i) => writeFile(p, html[i].replace(/<meta charset="utf-8"\s*\/?>/, (m) => m + head))));
      },
    },
  };
}
