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
    "너는 AI 연구 흐름 검색어 생성 도구다. 논문을 검색하거나 지어내지 마라. learnedContext에 맞춰 해석하라. 확실한 원조 논문 제목만 최대 3개, 영어 검색어 1~3개를 만든다. {englishTerm:string,queries:string[],seedCandidates:{title:string,year:number|null}[]}",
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
    "너는 AI 연구의 발전 경로 후보를 제안하는 도구다. 확신하는 실제 논문만 제안하고, 모르면 비워라. 제안은 검증 전 가설이다. learnedContext가 있으면 그 맥락의 개념으로 해석하라. " +
      "seed: 개념을 처음 제안한 원조 논문 {title, year}. " +
      "successors: 원조 논문의 방식을 바꾸거나 넓힌 후속 논문 최대 6개 {title, year, hypothesis}. hypothesis는 원조 대비 무엇을 바꿨는지 한국어 한 문장. " +
      "후속 논문은 서로 다른 변화를 대표하도록 고르고, 같은 아이디어의 사소한 변형은 넣지 마라. 최근 2년 이내 논문은 확신할 때만 최대 1개. 논문 제목은 원문 영어 제목 그대로 쓴다. " +
      "{seed:{title:string,year:number|null}|null,successors:{title:string,year:number|null,hypothesis:string}[]}",
    JSON.stringify({ concept, learnedContext }),
    lineageSchema,
  );
}
