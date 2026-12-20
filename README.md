# AI 진입창 레이더

네이버 쇼핑 수요가 늘고 있는 상품 카테고리에서, AI 서비스들이 어떤 브랜드를 답하는지와 그 구도가 굳어지는 중인지, 아직 유동적인지를 매주 판정해 보여줍니다. GenRank.com 개발 공모전 2027 출품작입니다.

> AI 노출은 판매·품질 순위가 아닙니다. 판정과 지표는 이 서비스가 GenRank.com과 네이버 데이터랩 데이터로 계산한 값입니다.
> 출처: GenRank.com · 네이버 데이터랩

## 구조

```
GitHub Actions (월~수, /runs completed 확인 후)
  ├─ 수집: GenRank API, NAVER API HUB → Neon Postgres (원본 불변 저장)
  ├─ 계산: 지표 → 판정 → 파생 테이블
  ├─ 빌드: Astro 정적 사이트 (파생 테이블만 읽음)
  └─ 배포: Cloudflare Workers 정적 자산
```

방문자 요청 경로에는 서버와 외부 API 호출이 없습니다. API 키는 GitHub Actions 시크릿에만 있고 사이트에는 포함되지 않습니다.

| 영역 | 사용 |
|---|---|
| 화면 | Astro (정적 출력), TypeScript |
| 배치 | Node.js 22, TypeScript (tsx) |
| DB | Postgres (Neon), Drizzle ORM |
| 호스팅 | Cloudflare Workers 정적 자산 |
| 스케줄 | GitHub Actions |

## 로컬 실행

```bash
npm install
cp .env.example .env      # 값 채우기 (DB 없이도 화면은 "데이터 없음" 상태로 뜹니다)
npm run db:migrate        # DATABASE_URL 필요
npm run batch:weekly      # 수집·계산 (API 키 필요)
npm run dev               # http://localhost:4321
npm test
```

## 환경 변수

`.env.example` 참고. `.env`는 커밋하지 않습니다.

| 이름 | 쓰는 곳 |
|---|---|
| `DATABASE_URL` | 배치, 빌드 |
| `GENRANK_API_KEY` | 배치 |
| `NAVER_API_HUB_CLIENT_ID`, `NAVER_API_HUB_CLIENT_SECRET` | 배치 |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | 배포 (GitHub Actions) |

## 시크릿 보호

- `.gitleaks.toml`: 기본 규칙 + GenRank 키(`grk_`), 비밀번호가 든 Postgres 주소
- CI에서 gitleaks로 전체 이력 스캔
- `npm install` 시 `.githooks/pre-commit`이 걸려, gitleaks가 설치돼 있으면 커밋 전에 스캔
- GitHub 저장소 설정의 Secret scanning과 Push protection도 켭니다

## 데이터 모델

`src/db/schema.ts` 참고. `raw_responses`는 INSERT만 하고, 지표와 판정은 원본에서 언제든 재계산합니다. 네이버 지수는 같은 요청 안에서만 비교할 수 있어 `request_group_id`를 함께 저장합니다.

## 지표와 한계

지표 공식, 임계값(`config/thresholds.json`), 카테고리 매핑(`data/category_mapping.csv`), 알 수 없는 것들은 사이트의 "방법론·한계" 페이지에 공개합니다.

## 사용한 AI 도구와 외부 코드

- Claude Code (Anthropic): 저장소 구조, 설정 파일, DB 스키마 초안, 코드 작성 보조. 모든 변경은 사람이 검토 후 커밋합니다.
- `scripts/probe/`의 1일 차 API 확인 스크립트(Python 표준 라이브러리만 사용)도 Claude Code로 작성했습니다
- 오픈소스 라이브러리: Astro, Drizzle ORM, postgres.js, Vitest, Wrangler, gitleaks (각 라이선스 따름)
