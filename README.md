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
| S2_API_KEY | Semantic Scholar의 x-api-key 헤더. 미설정 시 공개 한도가 적용되며 429가 발생할 수 있습니다. |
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

- [Semantic Scholar Graph API](https://api.semanticscholar.org/api-docs/graph)에서 제목을 대조하고 원조 후보와 인용을 조회합니다. 429면 Retry-After를 적용해 최대 3회 재시도합니다. influential이면서 methodology 인용인 상위 20개를 분류합니다.
- [arXiv API](https://info.arxiv.org/help/api/index.html)는 제목으로 최신 보조 자료를 찾습니다. 요청은 프로세스 내 직렬화하며 최소 3초 간격을 유지합니다. 인용 관계가 없는 자료는 자동으로 타임라인에 올리지 않습니다.
- [OpenReview API v2](https://docs.openreview.net/) 공개 submission과 Official_Review를 제목 일치로 연결합니다. 수동 자료는 `data/adoption.json`의 paperTitle과 adoptedBy 배열(name, source, url), `data/explainers.json`의 paperTitle, text, url 객체로 관리합니다.
- 관계 분류에서 인용 문장 대조를 통과한 대체·확장만 사용합니다. 적합성은 게재처 또는 서베이 유무로 판단합니다. 신호 기준을 완화한 노드에는 근거 약함을 표시합니다. 4개 미만이면 lineage는 확인한 노드만 반환하며 새 카드는 만들지 않습니다.
- POST /api/card는 기본 JSON, Accept 헤더가 text/event-stream이면 진행 단계와 최종 결과를 SSE로 보냅니다. POST /api/chat은 최근 6개 대화와 카드 근거로 답하고 출처 ID 검증 후 문장 단위로 스트리밍합니다.

## 배포 및 데이터 관리

Vercel 프로젝트의 Framework Preset을 **Next.js**로 두고 이전 dist 출력 경로와 빌드 명령 재정의를 해제하세요. 환경변수 변경 후 재배포하세요. Vercel Functions의 요청 크기 제한(약 4.5MB)은 앱의 20MB 제한보다 작습니다. 전체 20MB 지원과 강의·카드·채팅 간 안정적인 캐시 공유에는 영구 볼륨을 연결한 단일 Node.js 서버를 권장합니다. Vercel의 임시 디스크는 인스턴스 간 공유와 영속성이 보장되지 않습니다. 기본 데모 파일은 빌드에 포함됩니다.

강의 텍스트와 생성 결과는 서버 파일에 저장됩니다. 검색어는 논문 검색 서비스로, 관련 강의 텍스트·질문·대화는 모델 제공자에게 전송됩니다. 사용 권한이 있는 공개 가능 자료만 사용하세요. 공개 서비스 운영 전 인증, 요청 한도, 데이터 삭제 정책을 설정하세요. 브라우저에는 펼친 깊이(localStorage)와 탭별 대화(sessionStorage)를 저장합니다.
