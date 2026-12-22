/**
 * 빌드 결과에 실제로 나온 글자만 담은 글꼴을 굵기마다 한 파일로 만든다.
 * 글꼴이 늦게 오면 시스템 글꼴로 먼저 그렸다가 바뀌면서 글이 위아래로 흔들린다. 그래서
 * - 처음 들어왔을 때 글꼴을 가장 먼저 받고, 글꼴과 글이 다 준비된 뒤에 첫 화면을 보인다 (글이 나눠 오면 표의 칸 너비가 움직인다)
 * - 오래 캐시하므로(public/_headers) 다음 화면부터는 받을 것이 없다
 * - WAIT_MS 안에 못 받으면 이 화면은 시스템 글꼴로 끝까지 보이고, 도중에 바꾸지 않는다
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import subsetFont from "subset-font";

const WEIGHTS = [{ weight: 400, file: "IBMPlexSansKR-Regular.ttf" }, { weight: 600, file: "IBMPlexSansKR-SemiBold.ttf" }];
const WAIT_MS = 1200;
const READY = `(()=>{const c=document.documentElement.classList;let d=0;const show=(ok)=>{if(d++)return;if(!ok)c.add("system-font");c.remove("font-wait")};c.add("font-wait");Promise.all([new Promise((r)=>document.addEventListener("DOMContentLoaded",r,{once:true})),${WEIGHTS.map((w) => `document.fonts.load('${w.weight} 16px "IBM Plex Sans KR"')`).join(",")}]).then(()=>show(1),()=>show(0));setTimeout(show,${WAIT_MS},0)})()`;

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
          + `<style>${fonts.map((f) => `@font-face{font-family:"IBM Plex Sans KR";font-weight:${f.weight};font-display:swap;src:url(${f.url}) format("woff2")}`).join("")}.font-wait body{visibility:hidden}</style>`
          + `<script>${READY}</script>`;
        await Promise.all(pages.map((p, i) => writeFile(p, html[i].replace(/<meta charset="utf-8"\s*\/?>/, (m) => m + head))));
      },
    },
  };
}
