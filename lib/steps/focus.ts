import { z } from "zod";
import { callJSON } from "../llm";
import { get, set, hash } from "../cache";
import type { Domain, Focus } from "@/types";

/**
 * The student's "direction" box ("Transformer에서 시각 처리 모델 발전") is a search and
 * judging instruction, not background text: it becomes a field, a short Korean aspect and
 * English search queries for that direction. Without a model, keyword rules give the field.
 */
const rules: [RegExp, Domain, string][] = [
  [
    /시각|비전|이미지|영상|사진|vision|image|visual|video|detection|segmentation/i,
    "vision",
    "vision",
  ],
  [/음성|오디오|소리|speech|audio|voice|asr/i, "speech", "speech"],
  [
    /멀티\s*모달|멀티모달|이미지.{0,6}텍스트|텍스트.{0,6}이미지|vision.?language|multimodal|vlm/i,
    "multimodal",
    "multimodal",
  ],
  [
    /자연어|언어\s*모델|텍스트|번역|nlp|language model|text|llm/i,
    "nlp",
    "language model",
  ],
];
const aspects: [RegExp, string, string][] = [
  [
    /효율|경량|가볍|빠르|속도|메모리|양자화|efficient|fast|light|quantiz/i,
    "효율·경량화",
    "efficient",
  ],
  [
    /긴\s*문맥|긴\s*시퀀스|long\s*(context|sequence)/i,
    "긴 문맥 처리",
    "long context",
  ],
];

/** Branch choices ("label · 원조 논문: title") pick the origin, not a direction. */
export const isBranchContext = (text?: string) =>
  !!text && /원조 논문:/.test(text);

export function focusByRules(englishTerm: string, text: string): Focus | null {
  const domain = rules.find(([re]) => re.test(text));
  const aspect = aspects.find(([re]) => re.test(text));
  // Two fields named (e.g. image and text): the multimodal rule is checked before NLP.
  const multi = rules[2][0].test(text) ? rules[2] : null;
  const d = multi || domain;
  if (!d && !aspect) return null;
  const words = [aspect?.[2], d?.[2]].filter(Boolean).join(" ");
  return {
    text,
    domain: d ? d[1] : null,
    aspect:
      aspect?.[1] || (d ? domainKo[d[1]] + " 쪽 발전" : text.slice(0, 20)),
    queries: [words + " " + englishTerm],
    source: "rules",
  };
}
const domainKo: Record<Domain, string> = {
  nlp: "자연어 처리",
  vision: "비전",
  speech: "음성",
  multimodal: "멀티모달",
  general: "범용",
};

const schema = z.object({
  domain: z
    .enum(["nlp", "vision", "speech", "multimodal", "none"])
    .catch("none"),
  aspect: z.string().trim().min(1),
  queries: z
    .array(z.string().trim().min(3))
    .min(1)
    .transform((q) => q.slice(0, 3)),
});

export async function readFocus(
  concept: string,
  englishTerm: string,
  text?: string,
): Promise<Focus | null> {
  const t = text?.trim();
  if (!t || isBranchContext(t)) return null;
  const k = "focus-v1-" + hash(JSON.stringify([concept, englishTerm, t]));
  const hit = await get<Focus>(k, 90);
  if (hit) return hit;
  const out = await callJSON(
    "학생이 개념에 대해 '알고 싶은 방향'을 적었다. 이 방향은 어떤 후속 논문을 보여줄지 정하는 기준이다. " +
      "domain: 방향이 특정 분야를 가리키면 nlp / vision / speech / multimodal, 분야와 무관한 방향(효율화·이론·학습법)이면 none. " +
      "aspect: 방향을 한국어 명사구로 20자 이내(예: '이미지 인식 모델로의 확장'). " +
      "queries: 그 방향의 대표 논문을 Semantic Scholar에서 찾을 영어 검색어 2~3개. 개념 이름만 반복하지 말고 방향을 드러내는 말을 넣는다(예: 'vision transformer', 'transformer image classification', 'hierarchical vision transformer'). " +
      "{domain, aspect, queries}",
    JSON.stringify({ concept, englishTerm, direction: t }),
    schema,
  );
  const focus: Focus | null = out
    ? {
        text: t,
        domain: out.domain === "none" ? null : out.domain,
        aspect: out.aspect.slice(0, 30),
        queries: out.queries,
        source: "llm",
      }
    : focusByRules(englishTerm, t);
  if (focus) await set(k, focus);
  return focus;
}

/** How well a step fits the direction: the judged answer, else its field. */
export function fitOf(
  focus: Focus | null | undefined,
  sc?: { fitsFocus?: number; domain: Domain },
) {
  if (!focus || !sc) return undefined;
  if (sc.fitsFocus !== undefined) return sc.fitsFocus;
  if (!focus.domain) return undefined;
  return sc.domain === focus.domain ? 1 : 0;
}
