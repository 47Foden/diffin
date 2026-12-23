import { get, set, hash } from "./cache";
import { resolveSeed, makeQueries, proposeLineage } from "./steps/queries";
import { verifyLineage } from "./steps/verify";
import { proposalOnOpenSources } from "./steps/proposalOpen";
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
    "lineage-v6-" +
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
  const [queries, proposal] = await Promise.all([
    makeQueries(concept, learnedContext),
    proposeLineage(concept, learnedContext),
  ]);
  // The proposed origin is also a seed candidate.
  const plan = queries && {
    ...queries,
    seedCandidates: [
      ...(proposal?.seed?.title
        ? [{ title: proposal.seed.title, year: proposal.seed.year }]
        : []),
      ...queries.seedCandidates,
    ].slice(0, 3),
  };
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
  // Citation APIs gave too little: keep the LLM lineage papers that exist on arXiv/Crossref,
  // so there is always a timeline to show.
  let base: Lineage | null = graph;
  if (proposal?.successors.length) {
    const open = await proposalOnOpenSources(
      proposal,
      known || graph?.seed || null,
      (graph?.followups || []).map((c) => normalize(c.paper.title)),
    );
    if (open.seed && (open.followups.length || graph?.followups.length)) {
      progress?.(1);
      base = {
        provider: graph?.provider || "keyword",
        seed: open.seed,
        seedSource: known ? "s2" : graph?.seedSource || "llm-verified",
        englishTerm: plan?.englishTerm || concept,
        followups: [...open.followups, ...(graph?.followups || [])],
        open: {
          survey: graph?.open?.survey || null,
          related: [
            ...open.followups.map((c) => c.paper),
            ...(graph?.open?.related || []),
          ],
          arxiv: graph?.open?.arxiv || [],
        },
      };
      if (base.followups.length >= 2) {
        await set(key, base);
        return base;
      }
    }
  }
  const keyword = await openLineage(
    concept,
    plan,
    known || base ? undefined : progress,
    known || base?.seed,
  );
  if (keyword && base) {
    const seen = new Set(base.followups.map((c) => normalize(c.paper.title)));
    keyword.followups = [
      ...base.followups,
      ...keyword.followups.filter((c) => !seen.has(normalize(c.paper.title))),
    ];
    keyword.seedSource = base.seedSource;
  }
  const result = keyword || base;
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
