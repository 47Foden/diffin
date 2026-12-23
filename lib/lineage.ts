import { get, set, hash } from "./cache";
import { resolveSeed, makeQueries } from "./steps/queries";
import { citations } from "./semanticScholar";
import { openLineage } from "./openLineage";
import type { Paper, Citation } from "@/types";
export type Lineage = {
  provider: "open" | "s2";
  seed: Paper;
  seedSource: string;
  englishTerm: string;
  followups: Citation[];
  open?: { survey: Paper | null; related: Paper[]; arxiv: Paper[] };
};
async function loadLineage(
  concept: string,
  learnedContext?: string,
  progress?: (stage: number) => void,
) {
  const primary = !!process.env.S2_API_KEY;
  const key =
    "lineage-v3-" +
    hash(
      JSON.stringify([
        concept,
        learnedContext,
        primary,
        !!process.env.LLM_API_KEY,
      ]),
    );
  const hit = await get<Lineage>(key, 1);
  if (hit) {
    progress?.(1);
    return hit;
  }
  const plan = await makeQueries(concept, learnedContext);
  let known: Paper | undefined;
  let prior: Lineage | undefined;
  if (primary) {
    try {
      const source = await resolveSeed(concept, learnedContext, plan);
      if (source) {
        known = source.seed;
        progress?.(1);
        const followups = await citations(known.id);
        prior = { ...source, provider: "s2", followups };
        if (followups.some((c) => c.contexts.length)) {
          await set(key, prior);
          return prior;
        }
      }
    } catch (e) {
      console.warn(
        "Semantic Scholar unavailable, switching to open sources",
        String(e),
      );
    }
  }
  const alt = await openLineage(
    concept,
    plan,
    known ? undefined : progress,
    known,
  );
  const result = prior && !alt?.followups.length ? prior : alt;
  if (result && (result.provider === "s2" || result.followups.length))
    await set(key, result);
  return result;
}

const pending = new Map<string, Promise<Lineage | null>>();
export function lineage(
  concept: string,
  learnedContext?: string,
  progress?: (stage: number) => void,
) {
  const id = hash(
    JSON.stringify([
      concept,
      learnedContext,
      process.env.DIFFIN_CACHE,
      !!process.env.S2_API_KEY,
      !!process.env.LLM_API_KEY,
    ]),
  );
  const job = pending.get(id);
  if (job) return job;
  const active = loadLineage(concept, learnedContext, progress).finally(() =>
    pending.delete(id),
  );
  pending.set(id, active);
  return active;
}
