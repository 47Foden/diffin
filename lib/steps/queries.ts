import { z } from "zod";
import { callJSON } from "../llm";
import { normalize } from "../openreview";
import { sameTitle } from "../titles";
import { search, byCount } from "../semanticScholar";
const schema = z.object({
  englishTerm: z.string().trim().min(1),
  queries: z.array(z.string().trim().min(1)).min(1).max(3),
  seedCandidates: z
    .array(
      z.object({ title: z.string().min(1), year: z.number().int().nullable() }),
    )
    .max(3),
});
export function makeQueries(concept: string, learnedContext?: string) {
  return callJSON(
    "너는 AI 연구 흐름 검색어 생성 도구다. 논문을 검색하거나 지어내지 마라. learnedContext는 학생이 알고 싶은 방향일 수 있다: 같은 이름의 다른 개념을 가릴 때만 쓰고, seedCandidates와 queries[0]은 그 방향의 논문이 아니라 개념 자체를 처음 제안한 원조 논문을 찾도록 만든다. 확실한 원조 논문 제목만 최대 3개, 영어 검색어 1~3개를 만든다. {englishTerm:string,queries:string[],seedCandidates:{title:string,year:number|null}[]}",
    JSON.stringify({ concept, learnedContext }),
    schema,
  );
}
export async function resolveSeed(
  concept: string,
  learnedContext?: string,
  plan?: Awaited<ReturnType<typeof makeQueries>>,
) {
  const q =
    plan === undefined ? await makeQueries(concept, learnedContext) : plan;
  const englishTerm = q?.englishTerm || concept;
  const matches = [];
  for (const { title } of q?.seedCandidates || []) {
    const papers = await search(title);
    matches.push(...papers.filter((p) => sameTitle(p.title, title)));
  }
  if (matches.length)
    return {
      seed: matches.sort(byCount)[0],
      seedSource: "llm-verified" as const,
      englishTerm,
    };
  const seed = (await search(q?.queries[0] || englishTerm))[0];
  return seed ? { seed, seedSource: "fallback" as const, englishTerm } : null;
}

const lineageSchema = z.object({
  seed: z
    .object({ title: z.string().trim(), year: z.number().int().nullable() })
    .nullable(),
  successors: z
    .array(
      z.object({
        title: z.string().trim(),
        year: z.number().int().nullable(),
        hypothesis: z.string().trim().default(""),
      }),
    )
    .max(8)
    .transform((rows) => rows.filter((r) => r.title).slice(0, 6)),
});
export type Proposal = z.infer<typeof lineageSchema>;
/** The LLM proposes a lineage. Every title is a hypothesis that verifyLineage checks. */
export function proposeLineage(concept: string, learnedContext?: string) {
  return callJSON(
    "너는 AI 연구의 발전 경로 후보를 제안하는 도구다. 확신하는 실제 논문만 제안하고, 모르면 비워라. 제안은 검증 전 가설이다. learnedContext가 있으면 그 맥락의 개념으로 해석하고, 학생이 알고 싶은 방향이면 successors를 그 방향의 논문 위주로 고른다(seed는 개념 자체의 원조). " +
      "seed: 개념을 처음 제안한 원조 논문 {title, year}. " +
      "successors: 원조 논문의 방식을 바꾸거나 넓힌 후속 논문 최대 6개 {title, year, hypothesis}. hypothesis는 원조 대비 무엇을 바꿨는지 한국어 한 문장. " +
      "후속 논문은 서로 다른 변화를 대표하도록 고르고, 같은 아이디어의 사소한 변형은 넣지 마라. 최근 2년 이내 논문은 확신할 때만 최대 1개. 논문 제목은 원문 영어 제목 그대로 쓴다. " +
      "{seed:{title:string,year:number|null}|null,successors:{title:string,year:number|null,hypothesis:string}[]}",
    JSON.stringify({ concept, learnedContext }),
    lineageSchema,
  );
}

const branchSchema = z.object({
  branches: z
    .array(
      z.object({
        label: z.string().trim().min(1),
        description: z.string().trim().catch(""),
        seedTitle: z.string().trim().min(1),
        year: z.number().int().nullable().catch(null),
      }),
    )
    .catch([]),
});
/**
 * Research lines a keyword can mean (e.g. Attention: Seq2Seq / Transformer self-attention /
 * CNN channel attention). Each comes with its origin paper, verified on Semantic Scholar.
 */
export async function branchesOf(concept: string) {
  const out = await callJSON(
    "AI 개념 키워드가 서로 다른 연구 갈래로 해석될 수 있으면 대표 갈래를 최대 3개 제시한다. 갈래가 사실상 하나면 하나만 제시한다. " +
      "각 갈래: label(한국어 12자 이내, 예: 'Transformer Self-Attention'), description(한국어 한 문장), seedTitle(그 갈래의 원조 논문 원문 영어 제목, 확신하는 실제 논문만), year. " +
      "{branches:[{label,description,seedTitle,year}]}",
    JSON.stringify({ concept }),
    branchSchema,
  );
  return (out?.branches || []).slice(0, 3);
}
