/**
 * Cloudflare D1 / R2 / KV 접근. 인증은 wrangler 가 맡는다 (처음 한 번 `npx wrangler login`). 키를 코드나 .env 에 두지 않는다.
 * D1_TARGET=local 이면 로컬 시뮬레이터(.wrangler/state)에 쓴다 (테스트용). 기본은 remote.
 */
import { spawnSync } from "node:child_process";

export const D1_DATABASE = process.env.D1_DATABASE || "ai-entry-radar";
export const R2_BUCKET = process.env.R2_BUCKET || "ai-entry-radar-raw";
const target = () => (process.env.D1_TARGET === "local" ? "--local" : "--remote");

export function wrangler(args: string[], opts: { capture?: boolean } = {}): string {
  const bin = process.platform === "win32" ? "npx.cmd" : "npx";
  const r = spawnSync(bin, ["wrangler", ...args], {
    encoding: "utf8", maxBuffer: 256 * 1024 * 1024, shell: process.platform === "win32",
    stdio: opts.capture ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"],
  });
  if (r.status !== 0) throw new Error(`wrangler ${args.slice(0, 3).join(" ")} 실패 (exit ${r.status})\n${r.stderr ?? ""}`);
  return r.stdout ?? "";
}

/** SELECT 결과 행 */
export function d1Query<T = Record<string, unknown>>(sql: string): T[] {
  const out = wrangler(["d1", "execute", D1_DATABASE, target(), "--json", "--command", sql], { capture: true });
  const start = out.indexOf("[");
  const parsed = JSON.parse(out.slice(start)) as { results: T[] }[];
  return parsed.flatMap((p) => p.results ?? []);
}

export function d1ExecFile(file: string) {
  wrangler(["d1", "execute", D1_DATABASE, target(), "--yes", "--file", file]);
}

export function r2Put(key: string, file: string) {
  wrangler(["r2", "object", "put", `${R2_BUCKET}/${key}`, "--file", file, target(), "--content-type", "application/gzip"]);
}

export function r2Get(key: string, file: string) {
  wrangler(["r2", "object", "get", `${R2_BUCKET}/${key}`, "--file", file, target()]);
}

export function kvPut(key: string, file: string) {
  wrangler(["kv", "key", "put", key, "--path", file, "--binding", "FEED", target()]);
}

export function kvGet(key: string): string {
  return wrangler(["kv", "key", "get", key, "--text", "--binding", "FEED", target()], { capture: true });
}

/** SQL 리터럴 (D1/SQLite) */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return `'${s.replace(/'/g, "''")}'`;
}
