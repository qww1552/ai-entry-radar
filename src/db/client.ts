import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";
import { requireEnv } from "@/lib/env";

/** 배치와 정적 빌드에서만 쓴다. 브라우저로 나가는 코드에서 import 하지 않는다. */
export function getDb() {
  const sql = postgres(requireEnv("DATABASE_URL"), { max: 1, prepare: false, onnotice: () => {} });
  return { db: drizzle(sql, { schema }), sql, close: () => sql.end() };
}
