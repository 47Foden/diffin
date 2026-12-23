import { z } from "zod";
import { callJSON } from "../llm";
import { normalize } from "../openreview";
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
    matches.push(
      ...papers.filter((p) => normalize(p.title) === normalize(title)),
    );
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
