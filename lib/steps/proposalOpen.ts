import { searchArxiv } from "../arxiv";
import { normalize } from "../openreview";
import { extractPaper } from "../paperParser";
import { get, set, hash } from "../cache";
import type { Paper, Citation } from "@/types";
import type { Proposal } from "./queries";

/** The exact title on arXiv, or null. */
export async function findOpen(title: string): Promise<Paper | null> {
  const key = normalize(title);
  return (
    (await searchArxiv(title, 3, "title")).find(
      (p) => normalize(p.title) === key,
    ) || null
  );
}

/**
 * Fallback when Semantic Scholar is unavailable: keep every LLM-proposed paper that
 * exists on arXiv. Whether it cites the seed is checked from the
 * arXiv full text when possible; otherwise it stays unchecked (and is shown as weaker).
 */
export async function proposalOnOpenSources(
  proposal: Proposal,
  seed: Paper | null,
  skip: string[],
  timeLimit = 25000,
): Promise<{ seed: Paper | null; followups: Citation[] }> {
  const k =
    "proposal-arxiv-v2-" +
    hash(JSON.stringify([proposal, seed?.id || null, skip]));
  const hit = await get<{ seed: Paper | null; followups: Citation[] }>(k, 7);
  if (hit) return hit;
  const origin =
    seed || (proposal.seed?.title ? await findOpen(proposal.seed.title) : null);
  const seen = new Set([...skip, ...(origin ? [normalize(origin.title)] : [])]);
  const followups: Citation[] = [];
  for (const s of proposal.successors) {
    if (seen.has(normalize(s.title))) continue;
    const paper = await findOpen(s.title);
    // One year of slack: a preprint can predate the venue version of the origin.
    if (!paper || (origin && paper.year < origin.year - 1)) continue;
    seen.add(normalize(paper.title));
    followups.push({
      paper,
      contexts: [],
      intents: [],
      isInfluential: false,
      proposedBy: "llm",
      ...(s.hypothesis ? { hypothesis: s.hypothesis } : {}),
    });
  }
  if (origin) {
    const deadline = Date.now() + timeLimit;
    for (const c of followups
      .filter((c) => c.paper.source === "arxiv")
      .slice(0, 4)) {
      if (Date.now() >= deadline) break;
      const body = await extractPaper(c.paper, origin, deadline);
      if (body?.contexts.length) {
        c.contexts = body.contexts;
        c.origin = body.origin;
        c.cites = true;
      }
      if (body?.passages.length)
        c.paper = { ...c.paper, passages: body.passages };
    }
  }
  const result = { seed: origin, followups };
  if (origin && followups.length) await set(k, result);
  return result;
}
