/**
 * GenRank.com API 클라이언트 (요구사항 7.3). 배치에서만 쓴다. 키는 브라우저로 나가지 않는다.
 *
 * - 분당 한도: 응답 헤더(X-RateLimit-*)를 따라 남은 횟수가 0이면 다음 분까지 기다린다.
 * - 일 한도: X-Quota-Remaining 이 reserve 이하가 되면 QuotaReached 를 던져 배치를 멈춘다 (다음 날 이어서).
 * - 429 RATE_LIMITED / 503: Retry-After 만큼 기다렸다가 지수 백오프로 재시도.
 * - 캐시: 같은 요청은 rawCache 에서 읽고 API 를 부르지 않는다. mutable 한 요청은 cacheTag(예: 대상 주차)로 구분.
 * - X-GenRank-Stale 이 붙은 응답은 stale=true 로 저장하고 로그를 남긴다.
 */
import { requireEnv } from "@/lib/env";
import { getCached, putCached, type RawRecord } from "./rawCache";

const BASE = "https://www.genrank.com/api/v2";

export class QuotaReached extends Error {
  constructor(public remaining: number | null, message: string) { super(message); }
}

export interface FetchOptions {
  /** 캐시 키에만 쓰는 값 (요청에는 안 보냄). 예: 최신값을 주차별로 따로 보관할 때 대상 주차 */
  cacheTag?: string;
  /** true 면 캐시를 무시하고 새로 받는다 (기존 파일은 cacheTag 가 다르면 그대로 남는다) */
  refresh?: boolean;
  /** 이 상태 코드는 오류로 보지 않고 저장한다 (예: 404 WEEK_NOT_MEASURED) */
  acceptStatus?: number[];
}

export interface UsageStats { calls: number; cacheHits: number; quotaRemaining: number | null; monthRemaining: number | null }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class GenRankClient {
  readonly stats: UsageStats = { calls: 0, cacheHits: 0, quotaRemaining: null, monthRemaining: null };
  private minuteRemaining = Infinity;
  private minuteReset = 0;
  private lastCall = 0;
  private minIntervalMs = 2100; // 30/분 기준. 헤더를 보면 갱신한다.

  /**
   * @param known DB raw_responses 에 이미 있는 요청 키 (sync.ts requestKey). 다른 PC에서 실행해 로컬 캐시가 비어 있어도
   *              DB에 있는 지난 주차를 다시 받지 않게 한다.
   */
  constructor(private opts: { key?: string; reserve?: number; log?: (m: string) => void; known?: (source: string, endpoint: string, params: Record<string, unknown>) => boolean } = {}) {}

  /** 응답 본문이 필요 없을 때: 로컬 캐시나 DB에 이미 있으면 부르지 않는다. 새로 받았으면 true. */
  async ensure(endpoint: string, params: Record<string, string | number | undefined> = {}, fo: FetchOptions = {}): Promise<boolean> {
    const p: Record<string, unknown> = { language: "ko", ...params };
    for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
    const cacheParams = fo.cacheTag ? { ...p, __tag: fo.cacheTag } : p;
    if (this.opts.known?.("genrank", endpoint, cacheParams) || await getCached("genrank", endpoint, cacheParams)) {
      this.stats.cacheHits++;
      return false;
    }
    await this.get(endpoint, params, fo);
    return true;
  }

  private get key() { return this.opts.key ?? requireEnv("GENRANK_API_KEY"); }
  private log(m: string) { (this.opts.log ?? console.log)(m); }

  async get<T = any>(endpoint: string, params: Record<string, string | number | undefined> = {}, fo: FetchOptions = {}): Promise<RawRecord & { body: T }> {
    const p: Record<string, unknown> = { language: "ko", ...params };
    for (const k of Object.keys(p)) if (p[k] === undefined) delete p[k];
    const cacheParams = fo.cacheTag ? { ...p, __tag: fo.cacheTag } : p;
    if (!fo.refresh) {
      const hit = await getCached("genrank", endpoint, cacheParams);
      if (hit) { this.stats.cacheHits++; return hit as RawRecord & { body: T }; }
    }
    const rec = await this.fetchLive(endpoint, p, fo);
    const stored: RawRecord = { ...rec, params: cacheParams };
    await putCached(stored);
    return stored as RawRecord & { body: T };
  }

  private async fetchLive(endpoint: string, params: Record<string, unknown>, fo: FetchOptions): Promise<RawRecord> {
    const reserve = this.opts.reserve ?? 5;
    if (this.stats.quotaRemaining !== null && this.stats.quotaRemaining <= reserve) {
      throw new QuotaReached(this.stats.quotaRemaining, `GenRank 일 한도 거의 소진 (남은 ${this.stats.quotaRemaining}). 내일 이어서 실행하세요.`);
    }
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    const url = `${BASE}${endpoint}?${qs}`;
    for (let attempt = 0; attempt < 6; attempt++) {
      await this.pace();
      let res: Response;
      try {
        res = await fetch(url, { headers: { Authorization: `Bearer ${this.key}`, Accept: "application/json" } });
      } catch (err) {
        const wait = 2000 * 2 ** attempt;
        this.log(`  네트워크 오류, ${wait / 1000}s 후 재시도: ${(err as Error).message}`);
        await sleep(wait);
        continue;
      }
      this.stats.calls++;
      this.readHeaders(res.headers);
      const text = await res.text();
      let body: any;
      try { body = JSON.parse(text); } catch { body = { raw: text }; }
      if (res.status === 429 || res.status === 503) {
        if (body?.code === "QUOTA_EXCEEDED") {
          throw new QuotaReached(body?.remaining?.day ?? 0, `GenRank 한도 소진: ${body?.error ?? ""}`);
        }
        const ra = Number(res.headers.get("retry-after") ?? body?.retry_after_seconds ?? 0);
        const wait = Math.max(ra * 1000, 1000 * 2 ** attempt);
        this.log(`  ${res.status} ${body?.code ?? ""}: ${Math.round(wait / 1000)}s 대기 후 재시도`);
        await sleep(wait);
        continue;
      }
      if (res.status >= 500) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      const stale = res.headers.get("x-genrank-stale");
      if (stale) this.log(`  주의: stale 응답 (${stale}) ${endpoint}`);
      if (res.status !== 200 && res.status !== 304 && !(fo.acceptStatus ?? []).includes(res.status)) {
        throw new Error(`GenRank ${res.status} ${endpoint}: ${body?.code ?? ""} ${body?.error ?? text.slice(0, 200)}`);
      }
      return {
        source: "genrank", endpoint, params, fetchedAt: new Date().toISOString(),
        httpStatus: res.status, etag: res.headers.get("etag"), stale: Boolean(stale), body,
      };
    }
    throw new Error(`GenRank ${endpoint}: 재시도 한도 초과`);
  }

  private readHeaders(h: Headers) {
    const n = (k: string) => { const v = h.get(k); return v === null || v === "" ? null : Number(v); };
    const limit = n("x-ratelimit-limit");
    if (limit) this.minIntervalMs = Math.ceil(60000 / limit) + 50;
    this.minuteRemaining = n("x-ratelimit-remaining") ?? this.minuteRemaining;
    this.minuteReset = (n("x-ratelimit-reset") ?? 0) * 1000;
    this.stats.quotaRemaining = n("x-quota-remaining") ?? this.stats.quotaRemaining;
    this.stats.monthRemaining = n("x-quota-month-remaining") ?? this.stats.monthRemaining;
  }

  private paceChain: Promise<void> = Promise.resolve();

  /** 요청 시작 간격을 직렬로 맞춘다 (동시에 여러 요청이 떠 있어도 분당 한도를 넘지 않게) */
  private pace(): Promise<void> {
    const next = this.paceChain.then(() => this.paceOnce());
    this.paceChain = next.catch(() => undefined);
    return next;
  }

  private async paceOnce() {
    if (this.minuteRemaining <= 0 && this.minuteReset > Date.now()) {
      await sleep(this.minuteReset - Date.now() + 500);
      this.minuteRemaining = Infinity;
    }
    const wait = this.minIntervalMs - (Date.now() - this.lastCall);
    if (wait > 0) await sleep(wait);
    this.lastCall = Date.now();
    if (Number.isFinite(this.minuteRemaining)) this.minuteRemaining--;
  }
}
