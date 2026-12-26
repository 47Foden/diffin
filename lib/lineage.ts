import { get, set, hash } from "./cache";
import { makeQueries, proposeLineage } from "./steps/queries";
import { proposalOnOpenSources } from "./steps/proposalOpen";
import {
  citations,
  proposedOnS2,
  recommend,
  searchYears,
  surveyReferences,
  vectors,
  cosine,
} from "./semanticScholar";
import { buildChain, SIM_FLOOR, type Step } from "./chain";
import { judgeAll, scopeFromVerdict } from "./steps/judge";
import { classifyScope } from "./steps/scope";
import { findOrigin, defineMechanism } from "./steps/origin";
import { readFocus } from "./steps/focus";
import { jevEnabled } from "./jev";
import { openLineage } from "./openLineage";
import { normalize } from "./openreview";
import type {
  Paper,
  Citation,
  Provider,
  Purpose,
  Verdict,
  Scope,
  Focus,
} from "@/types";
export type Lineage = {
  provider: Provider;
  seed: Paper;
  seedSource: string;
  englishTerm: string;
  followups: Citation[];
  open?: { survey: Paper | null; related: Paper[]; arxiv: Paper[] };
  /** Timeline steps chosen by the citation chain, per purpose (S2 only). */
  chains?: Record<Purpose, Step[]>;
  /** JEV verdicts per candidate paper ID (when TYPESAFE_API_KEY is set). */
  verdicts?: Record<string, Verdict>;
  /** Scope and field per candidate (JEV, or the LLM without a JEV key). */
  scopes?: Record<string, Scope>;
  /** One-sentence definition of the concept's mechanism used for judging. */
  definition?: string;
  originDomain?: string;
  /** The student's direction, as read for searching and judging. */
  focus?: Focus;
};

const MAX_CANDIDATES = 25;

function dedupe(rows: Citation[]) {
  const seen = new Set<string>();
  return rows.filter((c) => {
    const k = normalize(c.paper.title);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const year = () => new Date().getFullYear();
/** Order for JEV judging: LLM proposals and citing papers first, then by similarity. */
function rankForJudging(
  rows: Citation[],
  vecs: Map<string, { vector?: number[] }>,
  seed: Paper,
) {
  const origin = vecs.get(seed.id)?.vector;
  const sim = (c: Citation) => {
    const v = vecs.get(c.paper.id)?.vector;
    return origin && v ? cosine(origin, v) : 0.5;
  };
  const first = (c: Citation) =>
    c.proposedBy === "llm" || c.proposedBy === "focus";
  return [...rows].sort(
    (a, b) =>
      Number(first(b)) - Number(first(a)) ||
      Number(!!b.contexts.length) - Number(!!a.contexts.length) ||
      sim(b) - sim(a),
  );
}
const loose = (
  paper: Paper,
  proposedBy: NonNullable<Citation["proposedBy"]>,
  isInfluential = false,
): Citation => ({
  paper,
  contexts: [],
  intents: [],
  isInfluential,
  proposedBy,
});
const surveyTitle = /\b(survey|review|overview)\b/i;

/**
 * Semantic Scholar lineage. The candidate pool comes from S2 only: papers citing the origin
 * (with citation sentences), the LLM's successors checked on S2, S2 recommendations,
 * recent papers (last two years, by year filter) and the key references of a recent survey.
 * SPECTER2 vectors then drive a citation chain over year buckets (see lib/chain.ts).
 */
async function fromS2(
  concept: string,
  learnedContext: string | undefined,
  plan: Awaited<ReturnType<typeof makeQueries>>,
  proposal: Awaited<ReturnType<typeof proposeLineage>>,
  progress?: (n: number) => void,
  focus?: Focus | null,
): Promise<{ result: Lineage | null; seed?: Paper }> {
  // The origin is chosen by content, not by title words (lib/steps/origin.ts).
  const source = await findOrigin(concept, learnedContext, plan);
  if (!source) return { result: null };
  progress?.(1);
  const seed = source.seed;
  const now = year();
  const term = plan?.englishTerm || concept;
  const definition = await defineMechanism(concept, learnedContext, seed);
  const soft = <T>(label: string, p: Promise<T>, fallback: T) =>
    p.catch((e) => {
      console.warn("S2 " + label, String(e));
      return fallback;
    });
  const cited = (await citations(seed.id, 40)).map((c) => ({
    ...c,
    cites: true,
    paper: { ...c.paper, refs: [seed.id] },
  }));
  const proposed = (
    await proposedOnS2((proposal?.successors || []).slice(0, 4), seed)
  ).map((c) =>
    c.cites ? { ...c, paper: { ...c.paper, refs: [seed.id] } } : c,
  );
  const similar = await soft(
    "recommendations",
    recommend(seed.id, 40),
    [] as Paper[],
  );
  // Recent papers come from S2's recommender (similar to the origin), not keyword search.
  const recent = (
    await soft(
      "recent recommendations",
      recommend(seed.id, 40, "recent"),
      [] as Paper[],
    )
  ).filter((p) => p.year >= now - 2);
  const surveys = await soft(
    "survey search",
    searchYears(term + " survey", now - 3 + "-", 10),
    [] as Paper[],
  );
  const survey = surveys
    .filter((p) => surveyTitle.test(p.title))
    .sort((a, b) => b.citationCount - a.citationCount)[0];
  const keyRefs = survey
    ? (await soft("survey references", surveyReferences(survey.id), []))
        .filter((r) => r.paper.year >= seed.year)
        .sort(
          (a, b) =>
            Number(b.isInfluential) - Number(a.isInfluential) ||
            b.paper.citationCount - a.paper.citationCount,
        )
        .slice(0, 40)
    : [];
  // The student's direction is searched for itself (e.g. "vision transformer"), across the
  // whole period and again for the last two years, so its papers are in the pool.
  const directed: Paper[] = [];
  for (const q of focus?.queries || []) {
    directed.push(
      ...(await soft(
        "direction search",
        searchYears(q, seed.year + "-", 20),
        [] as Paper[],
      )),
      ...(await soft(
        "recent direction search",
        searchYears(q, now - 2 + "-", 10),
        [] as Paper[],
      )),
    );
  }
  const pool = dedupe([
    ...proposed,
    ...cited,
    ...keyRefs.map((r) => loose(r.paper, "survey", r.isInfluential)),
    ...similar.map((p) => loose(p, "similar")),
    ...directed.map((p) => loose(p, "focus")),
    ...recent.map((p) => loose(p, "recent")),
  ]).filter((c) => c.paper.id !== seed.id && c.paper.year >= seed.year - 1);
  const vecs = await soft(
    "embeddings",
    vectors([seed.id, ...pool.map((c) => c.paper.id)]),
    new Map(),
  );
  // JEV judges the strongest candidates first (it is cheap and fast; four at a time).
  const verdicts = new Map<string, Verdict>();
  // Scope (core / transfer to another field / application) and field of each candidate:
  // from JEV when it is configured, otherwise from the LLM.
  const scopes = new Map<string, Scope>();
  const judge = async (rows: Citation[], n: number) => {
    const top = rankForJudging(rows, vecs, seed).slice(0, n);
    if (jevEnabled()) {
      await judgeAll(term, seed, top, verdicts, definition, focus);
      for (const c of top) {
        const v = verdicts.get(c.paper.id);
        const sc = v && scopeFromVerdict(v);
        if (sc) scopes.set(c.paper.id, sc);
      }
    }
    const missing = top.filter((c) => !scopes.has(c.paper.id));
    if (missing.length)
      await classifyScope(definition, seed, missing, scopes, focus);
  };
  await judge(pool, focus ? 40 : 30);
  // Each chosen step brings in its own citing papers (and their vectors).
  const expand = async (id: string) => {
    const rows = (await citations(id, 40)).map((c) =>
      loose(
        {
          ...c.paper,
          refs: [id],
          // Sentences that cite the previous step, kept as passages (not about the origin).
          passages: [...(c.paper.passages || []), ...c.contexts].slice(0, 4),
        },
        "graph",
        c.isInfluential,
      ),
    );
    const fresh = await soft(
      "embeddings",
      vectors(rows.map((c) => c.paper.id)),
      new Map(),
    );
    fresh.forEach((v, k) => vecs.set(k, v));
    await judge(rows, 10);
    return rows;
  };
  // One timeline from the origin to the last two years (no separate "latest" view).
  const flow = await buildChain(
    seed,
    pool,
    "flow",
    vecs,
    expand,
    now,
    verdicts,
    scopes,
    focus,
  );
  const origin = vecs.get(seed.id)?.vector;
  const decorate = (p: Paper): Paper => {
    const v = vecs.get(p.id);
    const similarity =
      origin && v?.vector && p.id !== seed.id
        ? Math.round(cosine(origin, v.vector) * 1000) / 1000
        : undefined;
    return {
      ...p,
      ...(v?.tldr ? { tldr: v.tldr } : {}),
      ...(similarity !== undefined ? { similarity } : {}),
    };
  };
  const first = flow.map((s) => s.id);
  const followups = dedupe(pool)
    .map((c) => ({ ...c, paper: decorate(c.paper) }))
    .sort(
      (a, b) =>
        Number(first.includes(b.paper.id)) -
          Number(first.includes(a.paper.id)) ||
        (b.paper.similarity ?? 0.5) - (a.paper.similarity ?? 0.5),
    )
    .filter(
      (c) =>
        first.includes(c.paper.id) ||
        c.paper.similarity === undefined ||
        c.paper.similarity >= SIM_FLOOR,
    )
    .slice(0, MAX_CANDIDATES);
  if (!followups.length) return { result: null, seed: decorate(seed) };
  return {
    seed: decorate(seed),
    result: {
      ...source,
      seed: decorate(seed),
      provider: "s2",
      followups,
      chains: { flow, latest: flow },
      ...(verdicts.size ? { verdicts: Object.fromEntries(verdicts) } : {}),
      ...(scopes.size ? { scopes: Object.fromEntries(scopes) } : {}),
      definition,
      ...(source.domain ? { originDomain: source.domain } : {}),
      ...(focus ? { focus } : {}),
    },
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
  direction?: string,
) {
  const key =
    "lineage-v12-" +
    hash(
      JSON.stringify([
        concept,
        learnedContext,
        direction,
        !!process.env.S2_API_KEY,
        !!process.env.LLM_API_KEY,
        jevEnabled(),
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
  const focus = await readFocus(
    concept,
    queries?.englishTerm || concept,
    direction,
  );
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
    const s2 = await fromS2(
      concept,
      learnedContext,
      plan,
      proposal,
      progress,
      focus,
    );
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
  direction?: string,
) {
  const id = hash(
    JSON.stringify([
      concept,
      learnedContext,
      direction,
      process.env.DIFFIN_CACHE,
      !!process.env.S2_API_KEY,
      !!process.env.LLM_API_KEY,
    ]),
  );
  const job = pending.get(id);
  if (job) return job;
  const active = loadLineage(
    concept,
    learnedContext,
    progress,
    direction,
  ).finally(() => pending.delete(id));
  pending.set(id, active);
  return active;
}
