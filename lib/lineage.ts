import { get, set, hash } from "./cache";
import { resolveSeed } from "./steps/queries";
import { citations } from "./semanticScholar";
import type { Citation } from "@/types";
type Lineage = NonNullable<Awaited<ReturnType<typeof resolveSeed>>> & {
  followups: Citation[];
};
export async function lineage(
  concept: string,
  learnedContext?: string,
  progress?: (stage: number) => void,
) {
  const key =
    "lineage-" +
    (process.env.LLM_API_KEY ? "l2-" : "basic-") +
    concept +
    (learnedContext ? "-" + hash(learnedContext) : "");
  const hit = await get<Lineage>(key);
  if (hit) {
    progress?.(1);
    return hit;
  }
  const source = await resolveSeed(concept, learnedContext);
  if (!source) return null;
  progress?.(1);
  const data = { ...source, followups: await citations(source.seed.id) };
  await set(key, data);
  return data;
}
