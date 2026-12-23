import { findByTitle, searchWorks, citingWorks } from "../openalex";
import { normalize } from "../openreview";
import { extractPaper } from "../paperParser";
import type { Paper, Citation } from "@/types";
import type { Lineage } from "../lineage";
import type { makeQueries, Proposal } from "./queries";

const surveyTitle = /\b(survey|review|overview)\b/i;
const year = new Date().getFullYear();

/** Words of the concept (and its English name) that a related paper should mention. */
function mentions(p: Paper, terms: string[]) {
  const text = normalize(p.title + " " + p.abstract);
  return terms.some((t) => {
    const key = normalize(t);
    return key.length >= 3 && text.includes(key);
  });
}

async function resolveSeed(
  terms: string[],
  titles: string[],
): Promise<{ seed: Paper; seedSource: Lineage["seedSource"] } | null> {
  for (const title of titles) {
    const hit = (await findByTitle(title))[0];
    if (hit) return { seed: hit, seedSource: "llm-verified" };
  }
  // Fallback: the most cited paper that names the concept in its title; older wins a tie.
  const rows = (await searchWorks(terms[0], 15)).filter(
    (p) =>
      !surveyTitle.test(p.title) &&
      terms.some((t) => normalize(p.title).includes(normalize(t))),
  );
  const seed = rows.sort(
    (a, b) => b.citationCount - a.citationCount || a.year - b.year,
  )[0];
  return seed ? { seed, seedSource: "fallback" } : null;
}

/**
 * Check an LLM lineage proposal against OpenAlex: keep titles that exist, mark whether they
 * cite the seed, add the seed's most cited citing works, then read citation sentences from arXiv.
 */
export async function verifyLineage(
  concept: string,
  plan: Awaited<ReturnType<typeof makeQueries>>,
  proposal: Proposal | null,
  progress?: (n: number) => void,
  known?: Paper,
  timeLimit = 25000,
): Promise<Lineage | null> {
  const term = plan?.englishTerm || concept;
  const terms = [...new Set([term, concept, ...(plan?.queries || [])])];
  let seed = known,
    seedSource: Lineage["seedSource"] = known ? "s2" : "fallback";
  if (!seed) {
    const titles = [
      ...(proposal?.seed?.title ? [proposal.seed.title] : []),
      ...(plan?.seedCandidates.map((c) => c.title) || []),
    ];
    const found = await resolveSeed(terms, titles);
    if (!found) return null;
    ({ seed, seedSource } = found);
  }
  progress?.(1);
  // A seed from Semantic Scholar needs its OpenAlex ID for the citation checks.
  const graphSeed =
    seed.source === "openalex" ? seed : (await findByTitle(seed.title))[0];
  const seedKey = normalize(seed.title);

  const proposed = await Promise.all(
    (proposal?.successors || []).map(async (s) => {
      const paper = (await findByTitle(s.title))[0];
      return paper ? { paper, hypothesis: s.hypothesis } : null;
    }),
  );
  const graph = graphSeed ? await citingWorks(graphSeed.id, 50) : [];
  const rows: Citation[] = [];
  const seen = new Set([seedKey]);
  function add(p: Paper, proposedBy: "llm" | "graph", hypothesis?: string) {
    const key = normalize(p.title);
    if (seen.has(key) || p.year < seed!.year - 1 || p.year > year) return;
    seen.add(key);
    rows.push({
      paper: p,
      contexts: [],
      intents: [],
      isInfluential: false,
      proposedBy,
      cites:
        proposedBy === "graph" ||
        !!(graphSeed && p.refs?.includes(graphSeed.id)),
      ...(hypothesis ? { hypothesis } : {}),
    });
  }
  for (const row of proposed) if (row) add(row.paper, "llm", row.hypothesis);
  graph
    .filter((p) => !surveyTitle.test(p.title) && mentions(p, terms))
    .slice(0, 10)
    .forEach((p) => add(p, "graph"));

  // Citation sentences from arXiv full text, LLM proposals first. arXiv allows one request every 3 s.
  const deadline = Date.now() + timeLimit;
  const readable = rows.filter((c) => c.cites && c.paper.arxivId).slice(0, 8);
  for (const c of readable) {
    if (Date.now() >= deadline) break;
    const body = await extractPaper(
      { ...c.paper, id: c.paper.arxivId!, source: "arxiv" },
      seed,
      deadline,
    );
    if (body?.contexts.length) {
      c.contexts = body.contexts;
      c.origin = body.origin;
    }
    if (body?.passages.length)
      c.paper = { ...c.paper, passages: body.passages };
  }

  const surveys = await searchWorks(term + " survey", 10);
  const survey =
    surveys
      .filter(
        (p) =>
          surveyTitle.test(p.title) && p.year >= year - 3 && mentions(p, terms),
      )
      .sort((a, b) => b.citationCount - a.citationCount)[0] || null;
  return {
    provider: "openalex",
    seed,
    seedSource,
    englishTerm: term,
    followups: rows,
    open: { survey, related: rows.map((c) => c.paper), arxiv: [] },
  };
}
