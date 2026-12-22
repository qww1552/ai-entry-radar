/**
 * 네이버 데이터랩 쇼핑인사이트 수집 (NAVER API HUB, 요구사항 3.2, 7.2-2).
 *
 * - ratio 는 "한 요청 안의 최댓값 = 100" 인 상대 지수다. 다른 요청끼리는 비교하지 않는다.
 *   그래서 카테고리 하나의 2년치(주간)를 요청 하나로 받고, 지표도 그 요청 안에서만 계산한다.
 * - naver_mode=category: 분야 추이 API, cid 마다 묶음 하나 (최대 3개, 같은 요청이라 합산 가능).
 * - naver_mode=keywords: 분야 cid 안의 키워드 추이 API (키워드 최대 5개).
 * - 네이버 주간은 월요일 시작이다. 월요일~일요일로 맞춰 요청해 마지막 주가 잘리지 않게 한다.
 */
import { randomUUID } from "node:crypto";
import type { CategoryMap } from "@/lib/mapping";
import { requireEnv } from "@/lib/env";
import { addDays } from "@/lib/weeks";
import { getCached, putCached, type RawRecord } from "./rawCache";

const BASE = "https://naverapihub.apigw.ntruss.com";
export const DEMAND_HISTORY_WEEKS = 104;

/** 오늘 기준 마지막으로 끝난 네이버 주(월~일)의 월요일 */
export function lastCompleteNaverMonday(today = new Date()): string {
  // KST 기준으로 판단 (UTC+9)
  const kst = new Date(today.getTime() + 9 * 3600_000);
  const dow = kst.getUTCDay(); // 0=일
  const todayKst = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate())).toISOString().slice(0, 10);
  const thisMonday = addDays(todayKst, dow === 0 ? -6 : 1 - dow);
  return addDays(thisMonday, -7);
}

export function demandRequest(m: CategoryMap, endMonday: string) {
  const startDate = addDays(endMonday, -7 * (DEMAND_HISTORY_WEEKS - 1));
  const endDate = addDays(endMonday, 6);
  if (m.naverMode === "keywords") {
    return {
      endpoint: "/shopping/v1/category/keywords",
      body: {
        startDate, endDate, timeUnit: "week",
        category: m.naverCids[0],
        keyword: m.naverKeywords.slice(0, 5).map((k) => ({ name: k, param: [k] })),
      },
    };
  }
  return {
    endpoint: "/shopping/v1/categories",
    // param 은 cid 1개만 받는다 → cid 마다 묶음 하나 (최대 3개). 같은 요청이라 합산할 수 있다.
    body: { startDate, endDate, timeUnit: "week", category: m.naverCids.slice(0, 3).map((c) => ({ name: c, param: [c] })) },
  };
}

async function post(endpoint: string, body: unknown): Promise<{ status: number; json: any }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${BASE}${endpoint}`, {
      method: "POST",
      headers: {
        "X-NCP-APIGW-API-KEY-ID": requireEnv("NAVER_API_HUB_CLIENT_ID"),
        "X-NCP-APIGW-API-KEY": requireEnv("NAVER_API_HUB_CLIENT_SECRET"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    let json: any;
    try { json = JSON.parse(text); } catch { json = { raw: text }; }
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    return { status: res.status, json };
  }
  throw new Error(`NAVER ${endpoint}: 재시도 한도 초과`);
}

export async function collectNaver(mapping: CategoryMap[], _targetWeek: string, opts: { endMonday?: string; log?: (m: string) => void } = {}) {
  const log = opts.log ?? console.log;
  const endMonday = opts.endMonday ?? lastCompleteNaverMonday();
  let calls = 0;
  for (const m of mapping) {
    const req = demandRequest(m, endMonday);
    const params = { genrankKey: m.genrankKey, ...req.body };
    if (await getCached("naver", req.endpoint, params)) continue;
    const { status, json } = await post(req.endpoint, req.body);
    calls++;
    if (status !== 200) {
      log(`  네이버 ${m.genrankKey}: ${status} ${JSON.stringify(json).slice(0, 200)}`);
      continue; // 오류 응답은 캐시하지 않는다 (다음 실행에서 다시 시도)
    }
    const rec: RawRecord = {
      source: "naver", endpoint: req.endpoint, params, requestGroupId: randomUUID(),
      fetchedAt: new Date().toISOString(), httpStatus: status, body: json,
    };
    await putCached(rec);
  }
  log(`네이버 수집: ${mapping.length}개 카테고리, API ${calls}회 (마지막 주 ${endMonday})`);
}
