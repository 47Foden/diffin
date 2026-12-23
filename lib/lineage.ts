import { get, set, hash } from "./cache";
import { resolveSeed, makeQueries, proposeLineage } from "./steps/queries";
import { verifyLineage } from "./steps/verify";
import { citations, proposedOnS2 } from "./semanticScholar";
import { normalize } from "./openreview";
import { openLineage } from "./openLineage";
import type { Paper, Citation, Provider } from "@/types";
export type Lineage = {
  provider: Provider;
  seed: Paper;
  seedSource: string;
  englishTerm: string;
  followups: Citation[];
  open?: { survey: Paper | null; related: Paper[]; arxiv: Paper[] };
};
/**
 * Search order:
 * 1) Semantic Scholar (with key, retries) 2) Semantic Scholar (no key, one try)
 * 3) OpenAlex citation graph + verified LLM lineage proposal
 * 4) arXiv/Crossref keyword search — only for the "related" list, never a verified lineage.
 */
async function loadLineage(
  concept: string,
  learnedContext?: string,
  progress?: (stage: number) => void,
) {
  const key =
    "lineage-v5-" +
    hash(
      JSON.stringify([
        concept,
        learnedContext,
        !!process.env.S2_API_KEY,
        !!process.env.LLM_API_KEY,
      ]),
    );
  const hit = await get<Lineage>(key, 1);
  if (hit) {
    progress?.(1);
    return hit;
  }
  const [plan, proposal] = await Promise.all([
    makeQueries(concept, learnedContext),
    proposeLineage(concept, learnedContext),
  ]);
  let known: Paper | undefined;
  try {
    const source = await resolveSeed(concept, learnedContext, plan);
    if (source) {
      known = source.seed;
      progress?.(1);
      const cited = await citations(known.id);
      // The citation sample can miss the well-known successors: add the verified LLM lineage.
      const proposed = await proposedOnS2(proposal?.successors || [], known);
      const seen = new Set(proposed.map((c) => normalize(c.paper.title)));
      const followups = [
        ...proposed,
        ...cited.filter((c) => !seen.has(normalize(c.paper.title))),
      ];
      if (followups.length >= 2 || followups.some((c) => c.contexts.length)) {
        const result: Lineage = { ...source, provider: "s2", followups };
        await set(key, result);
        return result;
      }
    }
  } catch (e) {
    console.warn(
      "Semantic Scholar unavailable" +
        (process.env.S2_API_KEY ? "" : " without a key") +
        ", switching to OpenAlex",
      String(e),
    );
  }
  const graph = await verifyLineage(
    concept,
    plan,
    proposal,
    known ? undefined : progress,
    known,
  );
  if (graph && graph.followups.length >= 2) {
    await set(key, graph);
    return graph;
  }
  const keyword = await openLineage(
    concept,
    plan,
    known || graph ? undefined : progress,
    known || graph?.seed,
  );
  const result = keyword || graph;
  if (result?.followups.length) await set(key, result);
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
