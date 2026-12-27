# AI 빈자리

쇼핑 수요는 느는데 AI 답변에 아직 뚜렷한 강자가 없는 상품 카테고리를 매주 찾아 보여줍니다. 네이버 쇼핑 클릭과 AI 서비스 6곳의 답변을 함께 봅니다. GenRank.com 개발 공모전 2027 출품작입니다.

> AI 노출은 판매·품질 순위가 아닙니다. 판정과 지표는 이 서비스가 GenRank.com과 네이버 데이터랩 데이터로 계산한 값입니다.
> 출처: GenRank.com · 네이버 데이터랩

## 구조

```
로컬 PC에서 주 1회 (월요일 이후, GenRank /runs 가 completed 일 때)
  npm run weekly
  ├─ collect: GenRank API, NAVER API HUB → 원본 캐시(RAW_DIR, 받은 그대로 JSON)
  ├─ compute: 원본 → 지표 → 판정 → data/derived/feed.json (결정적, 부트스트랩 시드 고정)
  ├─ publish: 새 원본 → Cloudflare R2 (gzip 묶음) + D1 raw_index, 계산 결과 → D1 파생 테이블 + KV (자동 배포용)
  ├─ build:   Astro 정적 사이트 (계산 결과만 읽음)
  └─ deploy:  Cloudflare Workers 정적 자산 (wrangler)

main 에 머지할 때마다 (Cloudflare Workers Builds)
  npm run build (KV 에서 최신 계산 결과를 받아 빌드) → npx wrangler deploy
```

방문자 요청 경로에는 서버, DB, 외부 API 호출이 없습니다. API 키는 로컬 `.env`에만 있고 배포된 사이트에는 포함되지 않습니다.
그래서 2027-01-20 이후 GenRank 기본 한도(하루 100회)로 돌아가도 사이트는 그대로 동작합니다.

| 영역 | 사용 |
|---|---|
| 화면 | Astro (정적 출력), TypeScript, 차트는 빌드 시점 SVG (외부 차트 라이브러리 없음) |
| 배치 | Node.js 22.23.4 이상 (Astro 7 요구), TypeScript (tsx), 로컬 실행 |
| 저장 | Cloudflare D1 (계산 결과, 원본 목록), Cloudflare R2 (원본 응답), Cloudflare KV (자동 배포용 계산 결과), 스키마·마이그레이션은 Drizzle |
| 호스팅 | Cloudflare Workers 정적 자산 |

### 쓰는 GenRank API

모두 배치에서만 부릅니다 (`src/batch/collectGenrank.ts`).

| 경로 | 쓰는 곳 |
|---|---|
| `GET /runs` | 이번 주 측정이 끝났는지 확인, 실패한 주는 판정 보류 |
| `GET /methodology` | 주차별 방법론 버전. 3.x 와 섞이지 않게 거름 |
| `GET /models` | AI 서비스 목록과 가중치 |
| `GET /categories/{key}` | 카테고리 이름과 정보 |
| `GET /categories/{key}/questions` | 카테고리에 속한 질문 목록 |
| `GET /questions/{slug}/results?week=` | 질문 하나의 한 주 답변 전체. 언급된 브랜드와 인용 출처를 셉니다 |

수요는 NAVER API HUB 의 쇼핑인사이트(`/shopping/v1/categories`, `/shopping/v1/category/keywords`)에서 받습니다.

### 한도 관리 (GenRank)

- 분당 한도는 응답 헤더(`X-RateLimit-*`)를 따라 맞추고, 429/503 은 `Retry-After` 만큼 기다려 재시도합니다.
- 일 한도(`X-Quota-Remaining`)가 바닥나면 멈추고, 다음 날 같은 명령으로 이어서 받습니다.
- 지난 주차 응답은 바뀌지 않으므로 한 번만 받습니다 (원본 캐시에 있으면 건너뜀, 새 PC에서는 `restore` 로 R2 에서 먼저 받음).
- 질문 × 주차별 전체 답변(`/questions/{slug}/results?week=`)을 받습니다. 20개 카테고리 약 140개 질문이라
  한 주에 약 140회입니다. 공모전 한도(하루 1,000회)가 있는 동안 2026-10-25 주부터 과거 주차를 모두 채워 둡니다.

## 로컬 실행

```bash
npm install
cp .env.example .env      # 값 채우기 (계산 결과가 없어도 화면은 "데이터 없음" 상태로 뜹니다)
npm run batch -- collect  # 수집 (API 키 필요). 한도에 걸리면 다음 날 다시 실행
npm run batch -- compute  # 지표·판정 계산 → data/derived/feed.json
npm run dev               # http://localhost:4321
npm test
```

Cloudflare 처음 설정 (한 번만):

```bash
npx wrangler login        # 브라우저로 로그인, 키를 파일에 두지 않음
npm run cf:setup          # D1 데이터베이스와 R2 버킷 생성 → 나온 database_id 를 wrangler.jsonc 에 넣기
npm run db:migrate        # D1 테이블 만들기
npm run batch -- restore  # (다른 PC에서 이어 받을 때) R2 의 원본을 내려받아 지난 주차를 다시 받지 않음
```

주간 갱신과 배포 (처음 한 번 `npx wrangler login`):

```bash
npm run weekly            # 최신 main 받기 → migrate → collect·compute·publish → 빌드 → Cloudflare 배포
```

코드만 바꿨을 때는 main 에 머지하면 Cloudflare 가 자동으로 빌드하고 배포합니다. 지표 계산(`src/metrics`, `src/batch/compute.ts`, `config`, `data`)을
바꿨다면 머지 뒤 `npm run weekly` 를 한 번 돌려야 새 계산이 사이트에 반영됩니다. KV 에 계산 결과가 없으면 자동 빌드는 실패하고 지금 사이트가 그대로 남습니다.

## 환경 변수

`.env.example` 참고. `.env`는 커밋하지 않습니다.

| 이름 | 쓰는 곳 |
|---|---|
| `GENRANK_API_KEY` | 배치 |
| `NAVER_API_HUB_CLIENT_ID`, `NAVER_API_HUB_CLIENT_SECRET` | 배치 |
| `SITE_URL` (선택) | 빌드. 공유 그림 주소와 조사 메모에 들어가는 사이트 주소, 기본은 현재 배포 주소 |
| `RAW_DIR` (선택) | 원본 캐시 위치, 기본 `data/raw` (git 제외) |

## 시크릿 보호

- `.env`는 `.gitignore`에 있고 `.env.example`만 커밋합니다
- `npm install` 시 커밋 전 훅(`.githooks/pre-commit`)이 걸려 `scripts/check-secrets.mjs`가 GenRank 키(`grk_`), 비밀번호가 든 DB 주소, `.env` 파일 커밋을 막습니다. 전체 검사: `npm run check:secrets`
- GitHub 저장소의 Secret scanning과 Push protection도 켜 둡니다

## 데이터 모델

`src/db/schema.ts` 참고. 원본 응답은 R2 에 추가만 하고(`raw_index` 가 목록), 지표와 판정은 원본에서 언제든 재계산해 D1 파생 테이블을 통째로 바꿉니다. 네이버 지수는 같은 요청 안에서만 비교할 수 있어 `request_group_id`를 함께 저장합니다.

## 지표와 판정 요약

자세한 공식과 한계는 사이트의 "계산 방법과 한계" 페이지(`src/pages/methodology.astro`)에 있습니다.

- **답변 단위**: 질문 1개 × AI 서비스 1곳 × 주 1회. 브랜드는 답변마다 한 번만 셉니다.
- **브랜드 묶기**: GenRank 엔티티(제품·브랜드 혼재)를 `data/brand_aliases.csv`, `data/entity_overrides.csv` 로 브랜드에 묶음. 결과는 `data/entity_brand_map.csv`.
- **패널**: 2026-12-06부터 국내 패널이 6곳이 되어, 모든 주를 남은 6곳으로만 계산합니다.
- **실효 브랜드 수** = 1 / HHI (HHI = Σ 점유율²). 최근 4주를 합쳐 계산하고, 주차별 층화 부트스트랩(1,000회, 시드 고정)으로 95% 구간을 냅니다.
- **집중 추세**: 최근 최대 8주 주별 HHI의 회귀 기울기 + 부트스트랩 구간 (모든 주에 있는 질문만).
- **수요**: 네이버 쇼핑인사이트 상대 지수, 같은 요청 안에서 최근 8주 / 직전 8주 − 1. 작년 같은 시기에도 그만큼 올랐으면 계절 요인으로 보고 증가로 치지 않습니다.
- **세부 품목**: `data/sub_items.csv` 의 품목(캡슐 커피머신, 로봇청소기 등)은 수요만 따로 재고, AI 답변 표본이 작아 판정은 내리지 않습니다.
- **첫 화면의 발견**: 쇼핑 클릭이 기준보다 더 는 품목 가운데, 1위 브랜드가 품목 답변의 80% 이상에 나온 품목(단골 브랜드가 있는 품목)을 셉니다. 카테고리, 브랜드, 질문마다 GenRank.com 원본 페이지로 잇습니다.
- **진입 검토안**: 품목을 고르면 1위 브랜드가 빠진 AI 답변을 찾아, 그 답변에 대신 나온 브랜드와 인용한 사이트를 세고(`src/metrics/gaps.ts`), 노릴 질문과 출처를 적은 문서를 만듭니다(`src/lib/plan.ts`). 품목마다 `/item/{질문 slug}/` 주소가 있습니다.
- **판정**: 4주 실효 브랜드 수 구간이 기준(`config/thresholds.json`)보다 확실히 크면 분산, 확실히 작으면 집중. 걸치면 추세가 뚜렷할 때만 그 방향, 아니면 판정 보류. 수요 증가 여부와 합쳐 진입 기회 / 강자 선점 / 수요 대기 / 진입 장벽.
- 카테고리 목록(`data/category_mapping.csv`), 임계값, 작품 이름은 공모전 MVP 기본값이며 조정할 수 있습니다.

## 사용한 AI 도구와 외부 코드

- Claude Code (Anthropic): 저장소 구조, 설정 파일, DB 스키마, 수집 배치, 지표·판정 코드, 화면 코드, 문서 작성 보조. 설계 결정과 검토는 사람이 합니다.
- `scripts/probe/`의 1일 차 API 확인 스크립트(Python 표준 라이브러리만 사용)도 Claude Code로 작성했습니다
- 오픈소스 라이브러리: Astro, Drizzle ORM, Vitest, Wrangler, tsx, dotenv, resvg-js, subset-font (각 라이선스 따름)
- 글꼴: IBM Plex Sans KR (SIL Open Font License 1.1). npm `@fontsource/ibm-plex-sans-kr` 의 글꼴을 TTF 로 바꿔 `assets/fonts` 에 두고, 빌드할 때 화면에 나온 글자만 담은 파일로 줄여 씁니다 (`src/lib/webfont.ts`)
