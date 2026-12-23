# Diffin

강의에서 배운 개념이 어떻게 변했는지 한 줄 답, 변화 이유, 타임라인, 논문 근거 순서로 살펴보는 학습 도구입니다. Next.js App Router, TypeScript, Tailwind CSS와 Node.js 서버를 사용합니다. 이전 Python 구현은 `legacy/`에 보관합니다.

## 로컬 실행

Node.js 22.13 이상을 사용하세요. Node.js 24에서 검증했습니다.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

[http://localhost:3000](http://localhost:3000)에서 시작합니다. 기존에 `.env.local`이 있다면 덮어쓰지 말고 필요한 항목만 추가하세요.

| 서버 환경변수 | 용도 |
| --- | --- |
| S2_API_KEY | 선택 사항. 설정하면 Semantic Scholar를 우선 사용하고, 생략하면 arXiv·Crossref로 바로 검색합니다. |
| LLM_API_KEY | OpenAI Chat Completions용 키. 새 카드 생성, 강의 분석, 후속 질문에 필요합니다. |
| LLM_MODEL | JSON 객체 출력과 temperature 0을 지원하는 모델. 기본값은 gpt-4.1-mini입니다. |
| DIFFIN_CACHE | 선택 사항. 런타임 JSON 캐시 경로입니다. 기본값은 로컬 data/cache, Vercel /tmp/diffin입니다. |

키를 브라우저에 노출하거나 커밋하지 마세요. 키 없이도 홈의 **데모 개념**에서 저장된 카드를 열 수 있습니다. 강의자료 모드는 텍스트가 포함된 PDF를 최대 20MB까지 받습니다. 페이지별 50자 미만은 건너뛰고 동일 파일은 SHA-256으로 재사용합니다. OCR은 지원하지 않습니다.

## 검증과 빌드

```sh
npm test
npm run build
npm start
curl 'http://localhost:3000/api/lineage?concept=BatchNorm'
curl 'http://localhost:3000/api/collect?concept=Attention'
curl -H 'Content-Type: application/json' -d '{"concept":"BatchNorm","purpose":"flow","demo":true}' http://localhost:3000/api/card
```

테스트는 격리된 캐시와 외부 API 대역을 사용합니다. 실제 생성에는 외부 호출 비용이 발생할 수 있습니다.

## 데모 갱신

```sh
npm run prewarm
```

서버를 따로 띄울 필요가 없습니다. BatchNorm, Attention, Post-Training Quantization을 각각 flow와 latest로 요청합니다. 요청 사이에는 3.1초를 두며 성공한 카드만 `data/cache/demo-0-flow.json` 등의 파일에 원자적으로 저장합니다. `preserved snapshot`은 API 실패 또는 키 미설정으로 이전 자료를 유지했다는 뜻입니다. 기존 생성 캐시를 건너뛰고 최신 결과를 받으려면 비어 있는 별도 경로를 지정해 실행하세요.

```sh
DIFFIN_CACHE="$(mktemp -d)" npm run prewarm
```

배포 전 갱신된 6개 파일의 출처와 내용을 검토하고 커밋하세요. 일반 검색 및 강의 캐시는 Git에서 제외됩니다. 기본 배포본은 arXiv 논문 초록을 직접 정리한 학습용 예시입니다. 흐름의 출발점과 역할은 해설을 위한 선택이며 자동 인용 검증을 거친 결과가 아닙니다. 확인하지 않은 신호는 꺼져 있습니다. 데모에서 최신 동향은 저장 시점의 후속 연구를 강조합니다.

## 수집과 근거

**Semantic Scholar 승인 대기 중에는 S2_API_KEY를 비워 두세요.** 새 AI 카드에는 LLM_API_KEY만 필요합니다. 논문 수집에는 별도 API 키가 필요 없습니다. 키워드 예시는 `/api/lineage?concept=GPTQ`입니다. 응답의 provider가 open이면 공개 수집 경로, s2이면 Semantic Scholar 인용 경로입니다.

1. [Semantic Scholar Graph API](https://api.semanticscholar.org/api-docs/graph) 키가 있으면 실제 검색 결과와 원조 후보의 제목을 대조합니다. 429는 Retry-After에 따라 최대 3회 재시도합니다. 인용 문맥이 있는 influential·methodology 후속 연구를 최대 20편 분류합니다. 키가 없거나 호출이 실패하거나 문맥을 확보하지 못하면 공개 수집을 시도합니다.
2. [arXiv API](https://info.arxiv.org/help/api/index.html)에서 관련 논문 15편, 최신 논문 10편, 서베이 3편과 검색어 확장 결과를 조회합니다. [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)에서 정규화 제목이 일치하는 논문의 DOI, 게재처, 인용 수를 보완합니다. 출발 논문의 정확한 제목을 대조하지 못하면 seedSource가 fallback이며 후보로 표시합니다.
3. 중복을 제거한 최대 15편 중 arXiv 원문 최대 10편을 조사합니다. HTML 참고문헌 링크를 우선 사용하고, 참고문헌 구조를 찾지 못하면 PDF의 숫자형 인용을 분석합니다. arXiv는 한 프로세스에서 3초 이상 간격으로 직렬 요청합니다. 본문 수집에는 약 41초의 시간 예산을 두며 파일당 최대 12MiB, PDF는 첫 45쪽까지만 처리합니다. 저자·연도형 PDF, 스캔 파일, 길이가 긴 논문 등에서 인용을 놓칠 수 있습니다.
4. 원문에서 확인한 인용 문장과 초록으로 관계를 판단합니다. 인용 근거를 대조한 대체·확장 관계에 검증·채택·적합성 중 두 신호를 우선 요구합니다. 4편 미만이면 한 신호까지 완화하고 표시합니다. 공개 경로에서는 직접 연결한 본문 인용이 있는 논문을 전환점 후보로 평가하며 Semantic Scholar 영향력 플래그는 부여하지 않습니다. 적합성에는 게재처, 서베이 또는 본문 발췌와 1,500자 이하의 초록을 사용합니다.
5. [OpenReview](https://docs.openreview.net/)의 제목 일치 공개 리뷰와 수동 자료를 보완합니다. `data/adoption.json`은 paperTitle과 adoptedBy 배열(name, source, url), `data/explainers.json`은 paperTitle, text, url 객체입니다. alphaXiv는 arXiv 논문에 대한 추가 열람 링크입니다.
6. POST /api/card는 JSON 또는 Accept: text/event-stream을 지원합니다. 카드가 완성되지 않으면 저장본 또는 확보된 논문 목록을 보여줍니다. HTTP 422 또는 SSE status 422의 data.discovery에 관련 연구가 포함될 수 있습니다. POST /api/chat은 최근 6개 대화와 캐시된 카드 근거만 사용합니다.

## 캐시 및 선택적 Supabase 연동

최신 검색과 수집 결과는 1일, 인용·서베이는 30일, 제목으로 확인한 공개 출발 논문은 90일 동안 재사용합니다. 본문은 arXiv 버전별, 관계 분류는 각 논문의 초록과 인용 문장별로 저장합니다. 최신 카드 1일, 흐름 카드 7일 이후에는 이전 결과를 표시하면서 갱신을 시도합니다. 외부 서비스의 일시적 제한으로 결과가 불완전할 수 있습니다.

여러 인스턴스에서 공개 논문 자료를 재사용하려면 Supabase SQL Editor에서 [scripts/cache.sql](scripts/cache.sql)을 실행하고 서버의 SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY를 설정하세요. 서비스 키는 브라우저에 노출하지 마세요. 공유 대상은 공개 검색·인용·원문 발췌·관계 분류이며 강의 파일, 개인별 카드, 대화는 제외됩니다. DIFFIN_CACHE를 명시한 경우 격리를 위해 파일만 사용합니다. Supabase를 설정하지 않아도 앱은 동작합니다.

## 배포 및 데이터 관리

Vercel의 Framework Preset은 **Next.js**, 루트는 저장소 최상위, 빌드 명령은 `npm run build`입니다. `next.config.mjs`의 `distDir`과 `vercel.json`의 `outputDirectory`가 모두 `dist`로 설정돼 있습니다. 화면에 `dist`가 잠겨 있어도 그대로 두세요. 이 폴더는 Next.js 서버 빌드 전용이며 다른 파일을 보관하면 빌드 중 삭제될 수 있습니다. 환경변수 변경 후 재배포하세요. Vercel Functions의 요청 크기 제한(약 4.5MB)은 앱의 20MB 제한보다 작습니다. 전체 20MB 지원과 강의·카드·채팅 간 안정적인 캐시 공유에는 영구 볼륨을 연결한 단일 Node.js 서버를 권장합니다. Vercel의 임시 디스크는 인스턴스 간 공유와 영속성이 보장되지 않습니다. 기본 데모 파일은 빌드에 포함됩니다.

강의 텍스트와 생성 결과는 서버 파일에 저장됩니다. 검색어는 논문 검색 서비스로, 관련 강의 텍스트·질문·대화는 모델 제공자에게 전송됩니다. 사용 권한이 있는 공개 가능 자료만 사용하세요. 공개 서비스 운영 전 인증, 요청 한도, 데이터 삭제 정책을 설정하세요. 브라우저에는 펼친 깊이(localStorage)와 탭별 대화(sessionStorage)를 저장합니다.
