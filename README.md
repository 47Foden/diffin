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
| S2_API_KEY | 권장. Semantic Scholar로 인용·유사도 기반 타임라인을 만듭니다. 없거나 실패하면 arXiv만 대안으로 씁니다. 배포 후 `/api/s2-check`로 키 동작을 확인할 수 있습니다. |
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

Semantic Scholar(S2)가 기본 검색 경로이고, arXiv가 유일한 대안입니다. 키워드 예시는 `/api/lineage?concept=GPTQ`입니다. 응답의 provider가 s2이면 Semantic Scholar 경로, arxiv이면 대안 경로입니다. 배포 후 `/api/s2-check`를 열면 S2 키와 LLM 키가 동작하는지(status, hint) 확인할 수 있습니다.

1. 출발 논문은 제목의 키워드가 아니라 내용으로 정합니다(`lib/steps/origin.ts`). LLM이 제안한 원조 후보, S2 검색 상위 논문, 그리고 검색 상위 논문들이 공통으로 인용하는 논문(공통 조상, 개수는 코드가 셈)을 후보로 모으고, JEV(없으면 LLM)가 개념을 처음 제안한 논문을 고릅니다. 이어서 LLM이 개념의 핵심 메커니즘을 한 문장으로 정의하고, 이후 판정은 이 정의를 기준으로 합니다. 요청은 키의 한도(초당 1건)에 맞춰 직렬로 보내고, 429는 최대 3회 재시도합니다.
2. 후속 연구 후보는 S2에서만 모읍니다. ① 출발 논문을 인용한 influential·methodology 인용 40건(인용 문장 포함) ② LLM이 제안한 후속 논문을 S2에서 제목으로 찾고 참고문헌으로 인용 여부 확인 ③ S2 Recommendations 유사 논문 ④ 최근 2년 논문(S2 연도 필터 검색) ⑤ 최근 3년 서베이가 인용한 핵심 논문. 후보 전체의 SPECTER2 임베딩·TLDR을 batch 요청으로 받습니다.
3. `lib/chain.ts`가 출발 연도부터 올해까지를 구간으로 나눠(중간 단계는 최근 9년 이내, 마지막 구간은 최근 2년; '흐름 이해/최신 동향' 구분 없이 타임라인 하나) 구간마다 한 편씩 고릅니다. 점수는 MMR(출발 논문과의 유사도 − 이미 고른 논문과의 유사도)에 앞 단계 인용·출발 논문 인용·연간 인용 수·서베이/LLM 제안을 더합니다. 한 편을 고를 때마다 그 논문을 인용한 논문을 후보에 추가해, 다음 단계가 앞 단계를 인용하는 흐름이 되도록 합니다.
3-1. 입력란 '알고 싶은 발전 방향'(예: 이미지 처리 모델로의 발전)은 `lib/steps/focus.ts`가 분야(vision 등)·방향·영어 검색어로 바꿉니다(LLM, 없으면 규칙). 방향 검색어로 S2를 따로 검색해 후보에 넣고, JEV/LLM이 후보마다 방향 일치(fits_focus)를 판정합니다. 체인은 방향에 맞는 논문을 3편 이상 담고, 요청하지 않은 분야의 논문은 뺍니다. 방향은 원조 논문 선택에는 쓰지 않습니다.
4. 후보마다 범위(core: 메커니즘 자체의 발전 / domain_transfer: 다른 분야로 확장 / application: 특정 과제 적용)와 분야를 판정합니다(JEV, 없으면 LLM). 타임라인은 core를 3편 이상, 분야 확장은 1편까지만 담고, 응용 논문과 메커니즘을 쓰지 않는 논문은 제외합니다. 최근 논문은 키워드 검색 대신 S2 추천(recent)에서 가져옵니다.
5. `TYPESAFE_API_KEY`가 있으면 TypeSafe JEV(의사결정 모델)가 후보마다 같은 연구 흐름 여부·논문 유형·원조와의 관계·한계 해결·변화 크기·근거 강도·학부생 이해도를 확률로 판정합니다(`lib/steps/judge.ts`). 같은 흐름 확률 0.4 이하나 서베이·벤치마크는 체인에서 제외하고, 확률을 선정 점수에 더합니다. 완성된 타임라인은 단계별 앞 단계 계승 여부와 전체 흐름 일관성을 다시 판정하고, 카드에 가로 막대그래프로 표시합니다.
6. 함께 읽을 연구는 4편만 고르고(`pickRelated`), 타임라인 단계 인용·방향 일치·메커니즘 개선·최근·인용 수로 정한 이유 태그와 LLM이 쓴 한 줄 이유를 함께 보여 줍니다.
7. 키워드가 여러 연구 갈래로 해석되면(예: Attention) `/api/branches`가 갈래별 원조 논문을 S2에서 확인해 보여주고, 학생이 고른 갈래로 검색합니다.
   S2 호출이 실패하면 LLM이 제안한 논문을 [arXiv API](https://info.arxiv.org/help/api/index.html)에서 정확한 제목으로 찾고, arXiv 키워드 검색 결과를 더합니다.
3. 중복을 제거한 최대 15편 중 arXiv 원문 최대 10편을 조사합니다. HTML 참고문헌 링크를 우선 사용하고, 참고문헌 구조를 찾지 못하면 PDF의 숫자형 인용을 분석합니다. arXiv는 한 프로세스에서 3초 이상 간격으로 직렬 요청합니다. 본문 수집에는 약 41초의 시간 예산을 두며 파일당 최대 12MiB, PDF는 첫 45쪽까지만 처리합니다. 저자·연도형 PDF, 스캔 파일, 길이가 긴 논문 등에서 인용을 놓칠 수 있습니다.
4. 인용 문장·본문·초록으로 관계(대체·확장·비교·단순 언급)와 근거 신뢰도를 판단합니다. 타임라인은 원조 포함 최대 5편이며, SPECTER2 유사도를 가장 크게 반영하고 관계·신뢰도·검증·채택·적합성 신호와 인용 수를 더한 점수로 고릅니다. 근거가 약한 논문으로 채운 자리는 '근거 약함'으로 표시합니다. 공개 경로에서는 직접 연결한 본문 인용이 있는 논문을 전환점 후보로 평가하며 Semantic Scholar 영향력 플래그는 부여하지 않습니다. 적합성에는 게재처, 서베이 또는 본문 발췌와 1,500자 이하의 초록을 사용합니다.
5. [OpenReview](https://docs.openreview.net/)의 제목 일치 공개 리뷰와 수동 자료를 보완합니다. `data/adoption.json`은 paperTitle과 adoptedBy 배열(name, source, url), `data/explainers.json`은 paperTitle, text, url 객체입니다. alphaXiv는 arXiv 논문에 대한 추가 열람 링크입니다.
6. POST /api/card는 JSON 또는 Accept: text/event-stream을 지원합니다. 카드가 완성되지 않으면 저장본 또는 확보된 논문 목록을 보여줍니다. HTTP 422 또는 SSE status 422의 data.discovery에 관련 연구가 포함될 수 있습니다. POST /api/chat은 최근 6개 대화와 캐시된 카드 근거만 사용합니다.

## 캐시 및 선택적 PostgreSQL 연동

최신 검색과 수집 결과는 1일, 인용·서베이는 30일, 제목으로 확인한 공개 출발 논문은 90일 동안 재사용합니다. 본문은 arXiv 버전별, 관계 분류는 각 논문의 초록과 인용 문장별로 저장합니다. 최신 카드 1일, 흐름 카드 7일 이후에는 이전 결과를 표시하면서 갱신을 시도합니다. 외부 서비스의 일시적 제한으로 결과가 불완전할 수 있습니다.

여러 인스턴스에서 공개 논문 자료를 재사용하려면 서버에 `DATABASE_URL`(PostgreSQL 연결 문자열)을 설정하세요. 표는 자동으로 만들어집니다. 공유 대상은 공개 검색·인용·원문 발췌·관계 분류이며 강의 파일과 개인별 카드는 제외됩니다. DIFFIN_CACHE를 명시한 경우 격리를 위해 파일만 사용합니다. 설정하지 않아도 앱은 동작합니다.

## 배포 및 데이터 관리

Vercel의 Framework Preset은 **Next.js**, 루트는 저장소 최상위, 빌드 명령은 `npm run build`입니다. `next.config.mjs`의 `distDir`과 `vercel.json`의 `outputDirectory`가 모두 `dist`로 설정돼 있습니다. 화면에 `dist`가 잠겨 있어도 그대로 두세요. 이 폴더는 Next.js 서버 빌드 전용이며 다른 파일을 보관하면 빌드 중 삭제될 수 있습니다. 환경변수 변경 후 재배포하세요. Vercel Functions의 요청 크기 제한(약 4.5MB)은 앱의 20MB 제한보다 작습니다. 전체 20MB 지원과 강의·카드·채팅 간 안정적인 캐시 공유에는 영구 볼륨을 연결한 단일 Node.js 서버를 권장합니다. Vercel의 임시 디스크는 인스턴스 간 공유와 영속성이 보장되지 않습니다. 기본 데모 파일은 빌드에 포함됩니다.

강의 텍스트와 생성 결과는 서버 파일에 저장됩니다. 검색어는 논문 검색 서비스로, 관련 강의 텍스트·질문·대화는 모델 제공자에게 전송됩니다. 사용 권한이 있는 공개 가능 자료만 사용하세요. 공개 서비스 운영 전 인증, 요청 한도, 데이터 삭제 정책을 설정하세요. 브라우저에는 펼친 깊이(localStorage)와 탭별 대화(sessionStorage)를 저장합니다.

## 논문 그림 정리 · 추천 이유 · 질문하기

- 타임라인에서 논문을 누르면 `/api/paper/[id]`가 arXiv 본문(HTML, 없으면 PDF)을 읽어 모델 구조 다이어그램, 실험 과정, 실험 설정 표, 주요 결과·ablation 막대그래프를 만듭니다(`lib/steps/visual.ts`). 그래프의 숫자는 본문에 그대로 있는 것만 남깁니다. 본문을 못 읽으면 초록으로 만들고, 그것도 안 되면 기존 요약을 보여 줍니다.
- 논문마다 "이 논문이 추천된 이유"(함께 읽을 연구는 "함께 읽으면 좋은 이유")를 누르면 옆 패널에 선정 근거와 JEV 추천 확률 막대가 열립니다.
- "질문하기"는 오른쪽 패널의 일반 챗봇입니다(LLM, Markdown·LaTeX). 카드는 참고 자료로만 줍니다.
- 완성된 카드는 그 세션에 저장되어, 왼쪽 목록에서 다시 열면 검색 없이 바로 뜹니다. 서버는 검색이 끝나면 페이지 연결이 끊겨도 카드를 세션에 저장하고, 페이지는 끊긴 동안 세션을 확인하며 기다립니다(카드 API는 최대 300초, 15초마다 연결 유지 신호). 브라우저에도 세션·카드·대화 사본을 둬서 DB가 없어도 같은 브라우저에서는 다시 열 수 있습니다.
- 탐색하기를 누를 때마다 세션이 하나 만들어져 왼쪽 목록에 제목(개념 · 방향)과 함께 쌓이고, 누르면 그 타임라인과 질문 기록이 다시 열립니다. 삭제할 수 있습니다.
- LLM은 OpenAI 호환 API면 됩니다: `LLM_API_KEY`, `LLM_MODEL`, 필요하면 `LLM_BASE_URL`(키 접두어로 자동 선택: `sk-or-` OpenRouter, `sk-ant-` Anthropic, `AIza` Gemini, 그 외 OpenAI. 값 앞뒤 공백·따옴표는 지움). 모델이 temperature나 JSON 모드를 거부하면 빼고 다시 보냅니다. `/api/s2-check`가 실제 요청 한 번으로 키·모델을 확인하고 실패 이유를 알려 줍니다.
- 세션과 질문 기록, 공유 연구 캐시는 PostgreSQL에 저장됩니다. `DATABASE_URL`(또는 `POSTGRES_URL`)에 연결 문자열만 넣으면 첫 요청 때 표를 만듭니다(`lib/db.ts`, 참고용 `scripts/schema.sql`). Vercel에서는 Marketplace의 Neon Postgres를 연결하면 이 변수가 자동으로 들어갑니다. 없으면 서버 임시 파일에 저장되며 인스턴스가 바뀌면 사라집니다. 로그인 없이 브라우저마다 무작위 ID로 구분합니다.
