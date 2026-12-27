/**
 * GenRank 질문 결과 → "답변" 단위.
 *
 * 답변 하나 = 질문 1개 × AI 서비스 1곳 × 주 1회. 집중도는 답변마다 브랜드를 한 번씩 세서 계산한다
 * (한 답변에서 같은 브랜드의 제품 세 개가 나와도 그 브랜드는 1회).
 *
 * 국내 패널은 2026-12-06 측정부터 8곳 → 6곳이 됐다 (Google AI Mode, Microsoft Copilot 제외). 추세가 패널 변경으로
 * 흔들리지 않게 모든 주차를 남은 6곳으로만 계산한다. 같은 서비스라도 모델 id가 바뀐 적이 있어 (예: Gemini 3.6 Flash →
 * 3.5 Flash-Lite) model_id 대신 "서비스 자리(slot)"로 맞춘다.
 */
import type { BrandResolver } from "./brands";

export type Slot = "chatgpt" | "claude" | "gemini" | "google-aio" | "naver-ai-tab" | "naver-briefing";

export const SLOTS: { slot: Slot; label: string }[] = [
  { slot: "chatgpt", label: "ChatGPT" },
  { slot: "naver-briefing", label: "네이버 AI 브리핑" },
  { slot: "claude", label: "Claude" },
  { slot: "gemini", label: "Gemini" },
  { slot: "google-aio", label: "Google AI 개요" },
  { slot: "naver-ai-tab", label: "네이버 AI 탭" },
];

export function slotOf(modelId: string): Slot | null {
  if (modelId.startsWith("openai/")) return "chatgpt";
  if (modelId.startsWith("anthropic/")) return "claude";
  if (modelId.startsWith("google/")) return "gemini";
  if (modelId === "serpapi/google-ai-overview") return "google-aio";
  if (modelId === "serpapi/naver-ai-mode") return "naver-ai-tab";
  if (modelId === "serpapi/naver-ai-overview") return "naver-briefing";
  return null; // 은퇴한 서비스 (google-ai-mode, copilot 등)
}

export interface Answer {
  week: string;
  question: string;
  slot: Slot;
  weight: number;
  /** 답변에 언급된 브랜드 (중복 제거, 브랜드 아님 제외) */
  brands: string[];
  /** 언급된 엔티티 이름 (원시 건수 확인용) */
  entities: { id: string; slug?: string; name: string; brand: string; method: string; isBrand?: boolean }[];
  citationTypes: string[];
  /** 인용한 사이트 (중복 제거) */
  sources: { domain: string; type: string }[];
}

export interface QuestionResultBody {
  question: { slug: string; text: string; status: string; categories: string[] };
  week_start: string;
  methodology_version: string;
  responses: {
    model_id: string;
    status: "ok" | "empty" | "failed";
    entities?: { id: string; slug?: string; name: string; rank: number }[];
    citations?: { type: string | null; domain: string }[];
  }[];
}

/** 같은 사이트의 PC·모바일 주소와 블로그별 주소를 하나로 모은다 */
export function siteOf(domain: string): string {
  const d = domain.toLowerCase().replace(/^(www|m|v3)\./, "");
  return d.endsWith(".tistory.com") ? "tistory.com" : d;
}

function sourcesOf(citations: { type: string | null; domain: string }[]): Answer["sources"] {
  const seen = new Map<string, string>();
  for (const c of citations) if (c.domain && !seen.has(siteOf(c.domain))) seen.set(siteOf(c.domain), c.type ?? "unclassified");
  return [...seen].map(([domain, type]) => ({ domain, type }));
}

/** 질문 결과 한 건 → 답변 목록. 실패한 응답과 은퇴 서비스는 뺀다. 빈 답변(언급 0)은 답변 수에 포함한다. */
export function toAnswers(body: QuestionResultBody, weights: Record<Slot, number>, resolver: BrandResolver): Answer[] {
  const out: Answer[] = [];
  for (const r of body.responses) {
    const slot = slotOf(r.model_id);
    if (!slot || r.status === "failed") continue;
    const entities = (r.entities ?? []).map((e) => ({ id: e.id, slug: e.slug, name: e.name, isBrand: resolver.isBrandName(e.name), ...resolver.resolve(e.name) }));
    const brands = [...new Set(entities.filter((e) => e.method !== "not_brand" && e.brand).map((e) => e.brand))];
    out.push({
      week: body.week_start, question: body.question.slug, slot, weight: weights[slot] ?? 0,
      brands, entities, citationTypes: (r.citations ?? []).map((c) => c.type ?? "unclassified"), sources: sourcesOf(r.citations ?? []),
    });
  }
  return out;
}
