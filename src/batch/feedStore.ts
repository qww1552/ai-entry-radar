/**
 * 계산 결과(feed.json)를 Cloudflare KV 에 보관한다 (비공개, 공개 저장소에는 올리지 않음).
 * main 에 머지하면 Cloudflare 가 저장소만 받아 빌드하므로, 빌드 직전에 여기서 최신 결과를 내려받는다.
 * 주간 배치가 배포보다 먼저 올리기 때문에 자동 배포가 옛 데이터로 되돌리는 일이 없다.
 * gzip 뒤 base64 로 저장한다 (wrangler 가 값을 표준 출력 글자로 돌려주므로).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { kvGet, kvPut } from "./cloudflare";
import { DERIVED_FILE, type Feed } from "./compute";

const KEY = "feed.json.gz.b64";

export function encodeFeed(json: string): string {
  return gzipSync(json).toString("base64");
}

/** 저장된 값을 풀고, 화면을 만들 수 있는 내용인지 확인한다. 아니면 오류를 내서 빈 사이트가 배포되지 않게 한다. */
export function decodeFeed(stored: string): { json: string; feed: Feed } {
  const b64 = stored.match(/H4sI[A-Za-z0-9+/]+=*/)?.[0]; // gzip 머리글. wrangler 안내문이 섞여도 값만 고른다
  if (!b64) throw new Error("KV 에 계산 결과가 없습니다. PC에서 `npm run batch -- push-feed` 를 먼저 실행하세요.");
  const json = gunzipSync(Buffer.from(b64, "base64")).toString("utf8");
  const feed = JSON.parse(json) as Feed;
  if (!feed.asOfWeek || !feed.reports?.length) throw new Error("KV 의 계산 결과가 비어 있습니다");
  return { json, feed };
}

export function pushFeed(log: (m: string) => void = console.log) {
  const value = encodeFeed(readFileSync(DERIVED_FILE, "utf8"));
  const { feed } = decodeFeed(value);
  const dir = mkdtempSync(path.join(tmpdir(), "radar-"));
  try {
    const file = path.join(dir, "feed.b64");
    writeFileSync(file, value);
    kvPut(KEY, file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  log(`자동 배포용 계산 결과를 KV 에 올림 (기준 주차 ${feed.asOfWeek})`);
}

export function pullFeed(log: (m: string) => void = console.log) {
  const { json, feed } = decodeFeed(kvGet(KEY));
  mkdirSync(path.dirname(DERIVED_FILE), { recursive: true });
  writeFileSync(DERIVED_FILE, json);
  log(`KV 에서 계산 결과를 받음 (기준 주차 ${feed.asOfWeek}, 카테고리 ${feed.reports.length}개)`);
}
