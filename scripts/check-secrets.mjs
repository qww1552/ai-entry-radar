#!/usr/bin/env node
// 커밋 전 시크릿 검사 (의존성 없음). 스테이징된 파일에서 키로 보이는 값을 찾으면 커밋을 막는다.
// 사용: .githooks/pre-commit 이 자동 실행. 수동: node scripts/check-secrets.mjs --all
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const RULES = [
  ["GenRank API 키", /grk_[A-Za-z0-9_\-]{16,}/],
  ["비밀번호가 든 Postgres 주소", /postgres(?:ql)?:\/\/[^:\s\/]+:[^@\s]+@[^\s'"]+/],
  ["Cloudflare API 토큰 변수", /CLOUDFLARE_API_TOKEN\s*=\s*['"]?[A-Za-z0-9_\-]{30,}/],
  ["NAVER 클라이언트 시크릿", /NAVER_API_HUB_CLIENT_SECRET\s*=\s*['"]?[A-Za-z0-9]{10,}/],
  ["개인 키", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const ALLOW = [/postgres:\/\/user:password@host\//];
const SKIP = [/^\.env\.example$/, /^package-lock\.json$/, /^scripts\/check-secrets\.mjs$/];

const all = process.argv.includes("--all");
const files = execFileSync("git", all ? ["ls-files"] : ["diff", "--cached", "--name-only", "--diff-filter=ACM"], { encoding: "utf8" })
  .split("\n").filter(Boolean).filter((f) => !SKIP.some((r) => r.test(f)));

const blocked = [];
for (const f of files) {
  if (f === ".env" || f.startsWith(".env.") && f !== ".env.example") { blocked.push(`${f}: .env 파일은 커밋하지 않습니다`); continue; }
  if (!existsSync(f)) continue;
  const text = all ? readFileSync(f, "utf8") : execFileSync("git", ["show", `:${f}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); // 기본 1MB 로는 글꼴 파일에서 멈춘다;
  text.split("\n").forEach((line, i) => {
    for (const [name, re] of RULES) {
      const m = line.match(re);
      if (m && !ALLOW.some((a) => a.test(m[0]))) blocked.push(`${f}:${i + 1}: ${name}`);
    }
  });
}
if (blocked.length) {
  console.error("시크릿으로 보이는 값이 있어 커밋을 막았습니다:\n  " + blocked.join("\n  "));
  process.exit(1);
}
