/**
 * 주간 배치 진입점 (요구사항 7.2). 로컬에서 `npm run weekly`로 실행한다. 지금은 뼈대만 있다.
 *
 * 1. GenRank /runs 확인 → 대상 주차가 completed 가 아니면 status=skipped 로 끝낸다.
 * 2. GenRank 수집 (매핑된 카테고리만) → raw_responses 에 INSERT
 * 3. 네이버 수집 (요청당 cid 최대 3개, request_group_id 기록) → raw_responses
 * 4. 원본에서 지표 계산 → 판정 → 파생 테이블 저장
 *
 * 레이트 리미터, ETag 조건부 요청, 백오프, 백필 큐는 1주 차에 구현한다.
 */
import "dotenv/config";

async function main() {
  console.log("weekly batch: not implemented yet (scaffold)");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
