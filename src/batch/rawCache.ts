/**
 * 원본 응답 캐시 (불변 저장, 요구사항 7.1).
 *
 * API 응답은 받은 그대로 JSON 파일 하나로 저장하고 다시 고치지 않는다. 같은 요청(엔드포인트 + 파라미터)이
 * 이미 캐시에 있으면 API를 다시 부르지 않으므로, 지난 주차 데이터는 한 번만 받는다 (한도 관리).
 * 지표는 이 파일들에서 계산하고, `npm run batch -- publish` 가 새 파일을 R2 묶음으로 올려 D1 raw_index 에 기록한다.
 *
 * 위치: RAW_DIR (기본 ./data/raw, git 에 올리지 않음). GenRank 인덱스를 재배포하지 않기 위해 저장소에 커밋하지 않는다.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile, rename } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

export interface RawRecord {
  source: "genrank" | "naver";
  endpoint: string;
  params: Record<string, unknown>;
  requestGroupId?: string | null;
  fetchedAt: string;
  httpStatus: number;
  etag?: string | null;
  stale?: boolean;
  body: unknown;
}

export function rawDir(): string {
  return path.resolve(process.env.RAW_DIR || "data/raw");
}

/** 파라미터 순서와 무관한 안정적인 키 */
export function canonicalParams(params: Record<string, unknown>): string {
  const keys = Object.keys(params).filter((k) => params[k] !== undefined && params[k] !== null).sort();
  return JSON.stringify(keys.map((k) => [k, params[k]]));
}

function fileFor(source: string, endpoint: string, params: Record<string, unknown>): string {
  const hash = createHash("sha256").update(`${endpoint}\n${canonicalParams(params)}`).digest("hex").slice(0, 20);
  const dir = endpoint.replace(/^\/+/, "").replace(/[^A-Za-z0-9_\-]+/g, "_").slice(0, 80) || "root";
  return path.join(rawDir(), source, dir, `${hash}.json`);
}

export async function getCached(source: string, endpoint: string, params: Record<string, unknown>): Promise<RawRecord | null> {
  const f = fileFor(source, endpoint, params);
  if (!existsSync(f)) return null;
  return JSON.parse(await readFile(f, "utf8")) as RawRecord;
}

export async function putCached(rec: RawRecord): Promise<void> {
  const f = fileFor(rec.source, rec.endpoint, rec.params);
  await mkdir(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  await writeFile(tmp, JSON.stringify(rec), "utf8");
  await rename(tmp, f);
}

/** RAW_DIR 기준 상대 경로 (R2 객체 키와 같다, 항상 / 구분) */
export function relKey(source: string, endpoint: string, params: Record<string, unknown>): string {
  return path.relative(rawDir(), fileFor(source, endpoint, params)).split(path.sep).join("/");
}

export interface CachedFile { key: string; file: string; text: string; rec: RawRecord }

/**
 * 캐시의 원본 파일을 하나씩 읽는다. dirFilter 로 엔드포인트 폴더를 골라 필요 없는 파일은 열지 않는다.
 */
export async function* allCached(dirFilter: (source: string, dir: string) => boolean = () => true): AsyncGenerator<CachedFile> {
  const root = rawDir();
  if (!existsSync(root)) return;
  for (const source of (await readdir(root)).sort()) {
    const sdir = path.join(root, source);
    for (const ep of (await readdir(sdir).catch(() => [])).sort()) {
      if (!dirFilter(source, ep)) continue;
      const edir = path.join(sdir, ep);
      for (const f of (await readdir(edir).catch(() => [])).sort()) {
        if (!f.endsWith(".json")) continue;
        const file = path.join(edir, f);
        const text = await readFile(file, "utf8");
        yield { key: `${source}/${ep}/${f}`, file, text, rec: JSON.parse(text) as RawRecord };
      }
    }
  }
}
