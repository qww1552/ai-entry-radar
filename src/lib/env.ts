/**
 * 환경 변수 접근. 키는 배치(GitHub Actions)와 빌드에서만 읽는다.
 * Astro에서 PUBLIC_ 접두사가 붙은 변수만 브라우저로 나가므로, 키에 PUBLIC_ 를 붙이지 않는다.
 */
export type EnvName = "DATABASE_URL" | "GENRANK_API_KEY" | "NAVER_API_HUB_CLIENT_ID"
  | "NAVER_API_HUB_CLIENT_SECRET";

export function readEnv(name: EnvName): string | undefined {
  return process.env[name] || undefined;
}

export function requireEnv(name: EnvName): string {
  const value = readEnv(name);
  if (!value) throw new Error(`환경 변수 ${name} 가 설정되지 않았습니다. .env.example 을 참고하세요.`);
  return value;
}
