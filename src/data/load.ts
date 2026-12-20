/**
 * 빌드 시점 데이터 로더. DB의 파생 테이블만 읽는다.
 * DATABASE_URL 이 없거나 데이터가 비어 있으면 빈 결과를 돌려주고, 화면은 "데이터 없음" 상태를 보여준다.
 */
import { desc } from "drizzle-orm";
import { readEnv } from "@/lib/env";
import { judgments } from "@/db/schema";

export type JudgmentRow = typeof judgments.$inferSelect;

export interface FeedData {
  asOfWeek: string | null;
  judgments: JudgmentRow[];
}

export async function loadFeed(): Promise<FeedData> {
  if (!readEnv("DATABASE_URL")) return { asOfWeek: null, judgments: [] };
  const { getDb } = await import("@/db/client");
  const { db, close } = getDb();
  try {
    const rows = await db.select().from(judgments).orderBy(desc(judgments.asOfWeek));
    const asOfWeek = rows[0]?.asOfWeek ?? null;
    return { asOfWeek, judgments: rows.filter((r) => r.asOfWeek === asOfWeek) };
  } finally {
    await close();
  }
}
