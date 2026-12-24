import { get, set, hash } from "./cache";
import { resolveSeed, makeQueries, proposeLineage } from "./steps/queries";
import { proposalOnOpenSources } from "./steps/proposalOpen";
import {
  citations,
  proposedOnS2,
  recommend,
  enrich,
  referencesOf,
} from "./semanticScholar";
import { openLineage } from "./openLineage";
import { normalize } from "./openreview";
import type { Paper, Citation, Provider } from "@/types";
export type Lineage = {
  provider: Provider;
  seed: Paper;
  seedSource: string;
  englishTerm: string;
  followups: Citation[];
  open?: { survey: Paper | null; related: Paper[]; arxiv: Paper[] };
};

/** Below this SPECTER2 similarity a paper is unlikely to be on the same research line. */
export const MIN_SIMILARITY = 0.6;
const MAX_CANDIDATES = 25;
/** How many top candidates get their reference list checked (one S2 request each). */
const CHECKED = 12;

function dedupe(rows: Citation[]) {
  const seen = new Set<string>();
  return rows.filter((c) => {
    const k = normalize(c.paper.title);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Semantic Scholar lineage: citing papers (with citation sentences), the LLM's proposed
 * successors verified on S2, and S2's recommended similar papers. All are ranked by SPECTER2
 * similarity to the origin, so the timeline keeps the papers closest to its research line.
 */
async function fromS2(
  concept: string,
  learnedContext: string | undefined,
  plan: Awaited<ReturnType<typeof makeQueries>>,
  proposal: Awaited<ReturnType<typeof proposeLineage>>,
  progress?: (n: number) => void,
): Promise<{ result: Lineage | null; seed?: Paper }> {
  const source = await resolveSeed(concept, learnedContext, plan);
  if (!source) return { result: null };
  progress?.(1);
  const seed = source.seed;
  const cited = await citations(seed.id);
  const proposed = await proposedOnS2(proposal?.successors || [], seed);
  const similar = await recommend(seed.id, 50).catch((e) => {
    console.warn("S2 recommendations", String(e));
    return [] as Paper[];
  });
  let rows = dedupe([
    ...proposed,
    ...cited,
    ...similar
      .filter((p) => p.year >= seed.year - 1)
      .map((paper) => ({
        paper,
        contexts: [],
        intents: [],
        isInfluential: false,
        proposedBy: "similar" as const,
      })),
  ]).filter((c) => c.paper.id !== seed.id);
  let origin = seed;
  try {
    const e = await enrich(
      seed,
      rows.map((c) => c.paper),
    );
    origin = e.seed;
    rows = rows.map((c, i) => ({ ...c, paper: e.papers[i] }));
  } catch (e) {
    console.warn(
      "S2 embeddings unavailable, ranking without similarity",
      String(e),
    );
  }
  const sim = (c: Citation) => c.paper.similarity;
  rows = rows
    // Far-off papers drop out, unless the LLM named them or they quote the origin.
    .filter(
      (c) =>
        sim(c) === undefined ||
        sim(c)! >= MIN_SIMILARITY ||
        c.proposedBy === "llm" ||
        c.contexts.length > 0,
    )
    .sort(
      (a, b) =>
        Number(b.proposedBy === "llm") - Number(a.proposedBy === "llm") ||
        (sim(b) ?? 0.5) - (sim(a) ?? 0.5) ||
        b.paper.citationCount - a.paper.citationCount,
    )
    .slice(0, MAX_CANDIDATES);
  // Check citation links of the top candidates: does each cite the origin, and which other
  // candidates does it cite? Citing papers get the citation sentences as evidence.
  const ids = new Set([seed.id, ...rows.map((c) => c.paper.id)]);
  for (const c of rows.slice(0, CHECKED)) {
    try {
      const refs = await referencesOf(c.paper.id);
      const toSeed = refs.find((r) => r.paperId === seed.id);
      c.paper = {
        ...c.paper,
        refs: refs.map((r) => r.paperId).filter((id) => ids.has(id)),
      };
      if (toSeed) {
        c.cites = true;
        if (!c.contexts.length) c.contexts = toSeed.contexts;
        if (!c.intents.length) c.intents = toSeed.intents;
        c.isInfluential ||= toSeed.isInfluential;
      } else if (c.proposedBy) c.cites = false;
    } catch (e) {
      console.warn("S2 references", c.paper.id, String(e));
    }
  }
  if (!rows.length) return { result: null, seed: origin };
  return {
    seed: origin,
    result: { ...source, seed: origin, provider: "s2", followups: rows },
  };
}

/** arXiv only: the LLM lineage found by exact title, plus keyword results. */
async function fromArxiv(
  concept: string,
  plan: Awaited<ReturnType<typeof makeQueries>>,
  proposal: Awaited<ReturnType<typeof proposeLineage>>,
  known?: Paper,
  progress?: (n: number) => void,
): Promise<Lineage | null> {
  const open = proposal?.successors.length
    ? await proposalOnOpenSources(proposal, known || null, [])
    : null;
  const seed = known || open?.seed || undefined;
  const keyword = await openLineage(
    concept,
    plan,
    seed ? undefined : progress,
    seed,
  );
  if (seed) progress?.(1);
  const followups = dedupe([
    ...(open?.followups || []),
    ...(keyword?.followups || []),
  ]);
  const origin = seed || keyword?.seed;
  if (!origin) return null;
  return {
    provider: "arxiv",
    seed: origin,
    seedSource: known
      ? "s2"
      : open?.seed
        ? "llm-verified"
        : keyword?.seedSource || "fallback",
    englishTerm: plan?.englishTerm || concept,
    followups,
    open: {
      survey: keyword?.open?.survey || null,
      related: followups.map((c) => c.paper),
      arxiv: keyword?.open?.arxiv || [],
    },
  };
}

/** Semantic Scholar first; arXiv is the only fallback. */
async function loadLineage(
  concept: string,
  learnedContext?: string,
  progress?: (stage: number) => void,
) {
  const key =
    "lineage-v8-" +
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
    const s2 = await fromS2(concept, learnedContext, plan, proposal, progress);
    known = s2.seed;
    const rows = s2.result?.followups || [];
    if (
      s2.result &&
      (rows.length >= 2 || rows.some((c) => c.contexts.length))
    ) {
      await set(key, s2.result);
      return s2.result;
    }
  } catch (e) {
    console.warn(
      "Semantic Scholar unavailable" +
        (process.env.S2_API_KEY ? "" : " (no S2_API_KEY)") +
        ", falling back to arXiv:",
      String(e),
    );
  }
  const result = await fromArxiv(concept, plan, proposal, known, progress);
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
