/** 원본 캐시(RAW_DIR) → DB raw_responses. 이미 들어간 요청은 건너뛴다 (INSERT 만, 수정 없음). */
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { rawResponses } from "@/db/schema";
import { allCached, canonicalParams, type RawRecord } from "./rawCache";

export function requestKey(r: Pick<RawRecord, "source" | "endpoint" | "params">): string {
  return createHash("sha256").update(`${r.source}\n${r.endpoint}\n${canonicalParams(r.params)}`).digest("hex");
}

export async function syncRaw(log: (m: string) => void = console.log) {
  const { db, close } = getDb();
  try {
    const existing = new Set((await db.select({ k: rawResponses.requestKey }).from(rawResponses)).map((r) => r.k));
    let inserted = 0, skipped = 0;
    let batch: (typeof rawResponses.$inferInsert)[] = [];
    const flush = async () => {
      if (!batch.length) return;
      await db.insert(rawResponses).values(batch).onConflictDoNothing();
      inserted += batch.length;
      batch = [];
    };
    for await (const r of allCached()) {
      const key = requestKey(r);
      if (existing.has(key)) { skipped++; continue; }
      existing.add(key);
      batch.push({
        source: r.source, endpoint: r.endpoint, params: r.params, requestKey: key,
        requestGroupId: r.requestGroupId ?? null, fetchedAt: new Date(r.fetchedAt), httpStatus: r.httpStatus,
        etag: r.etag ?? null, stale: Boolean(r.stale), body: r.body as object,
      });
      if (batch.length >= 25) await flush();
    }
    await flush();
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(rawResponses);
    log(`원본 동기화: 새로 ${inserted}건, 이미 있음 ${skipped}건, DB 합계 ${n}건`);
  } finally {
    await close();
  }
}
