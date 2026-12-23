import { searchArxiv } from "./arxiv";
import { searchCrossref } from "./crossref";
import { normalize } from "./openreview";
import { extractPaper } from "./paperParser";
import { get, set, hash } from "./cache";
import type { Paper, Citation } from "@/types";
import type { makeQueries } from "./steps/queries";
import type { Lineage } from "./lineage";

const survey = /\b(survey|review|overview)\b/i;
export function mergePapers(rows: Paper[]) {
  const map = new Map<string, Paper>();
  for (const paper of rows) {
    const key = normalize(paper.title),
      old = map.get(key);
    if (!key || !paper.year) continue;
    if (!old) {
      map.set(key, paper);
      continue;
    }
    const preferred = old.source === "arxiv" ? old : paper;
    map.set(key, {
      ...preferred,
      abstract: preferred.abstract || old.abstract || paper.abstract,
      year: Math.min(old.year, paper.year),
      citationCount: Math.max(paper.citationCount, old.citationCount),
      venue: old.venue || paper.venue,
      doi: old.doi || paper.doi,
    });
  }
  return [...map.values()];
}
function relevance(p: Paper, term: string) {
  const key = normalize(term),
    title = normalize(p.title);
  if (!key) return 0;
  if (title.startsWith(key)) return 4;
  if (title.includes(key)) return 3;
  if (normalize(p.abstract).includes(key)) return 2;
  const words = term.toLowerCase().match(/[a-z0-9]+/g) || [];
  return words.length > 1 && words.every((w) => title.includes(w)) ? 1 : 0;
}
export async function openLineage(
  concept: string,
  plan: Awaited<ReturnType<typeof makeQueries>>,
  progress?: (n: number) => void,
  known?: Paper,
): Promise<Lineage | null> {
  const term = plan?.englishTerm || concept;
  const titles = plan?.seedCandidates.map((p) => p.title) || [];
  const seedKey = "origin-" + hash(JSON.stringify([term, titles]));
  const previous = await get<Paper>(seedKey, 90);
  const [base, cross, latest, surveys] = await Promise.all([
    searchArxiv(term, 15, "relevant"),
    searchCrossref(term),
    searchArxiv(term, 10),
    searchArxiv(term, 3, "survey"),
  ]);
  const extra: Paper[] = [];
  if (!previous && !known) {
    for (const title of titles) {
      if (base.some((p) => normalize(p.title) === normalize(title))) continue;
      const [arxiv, doi] = await Promise.all([
        searchArxiv(title, 3, "title"),
        searchCrossref(title, 3),
      ]);
      extra.push(
        ...[...arxiv, ...doi].filter(
          (p) => normalize(p.title) === normalize(title),
        ),
      );
    }
  }
  for (const query of [...new Set(plan?.queries || [])]
    .filter((s) => normalize(s) !== normalize(term))
    .slice(0, 2)) {
    extra.push(...(await searchArxiv(query, 5, "relevant")));
  }
  const papers = mergePapers([
    ...base,
    ...latest,
    ...extra,
    ...cross,
    ...surveys,
  ]);
  const matched = papers
    .filter((p) => titles.some((t) => normalize(t) === normalize(p.title)))
    .sort((a, b) => b.citationCount - a.citationCount);
  const year = new Date().getFullYear();
  const candidates = papers.filter(
    (p) => p.year <= year && !survey.test(p.title) && relevance(p, term) > 0,
  );
  const seed =
    known ||
    previous ||
    matched[0] ||
    candidates
      .filter((p) => relevance(p, term) >= 3)
      .sort(
        (a, b) =>
          relevance(b, term) - relevance(a, term) ||
          b.citationCount - a.citationCount ||
          a.year - b.year,
      )[0] ||
    candidates[0];
  if (!seed) return null;
  if (!known && !previous && matched.length) await set(seedKey, seed);
  progress?.(1);
  const surveyPaper =
    papers
      .filter(
        (p) =>
          survey.test(p.title) &&
          p.year >= year - 2 &&
          p.year <= year &&
          relevance(p, term) > 0,
      )
      .sort((a, b) => b.citationCount - a.citationCount)[0] || null;
  const eligible = papers.filter(
    (p) =>
      p.year >= seed.year &&
      p.year <= year &&
      normalize(p.title) !== normalize(seed.title) &&
      !survey.test(p.title) &&
      [term, ...(plan?.queries || [])].some((q) => relevance(p, q) > 0),
  );
  const recent = eligible
    .filter((p) => p.source === "arxiv")
    .sort((a, b) => b.year - a.year || relevance(b, term) - relevance(a, term));
  const ranked = eligible.sort(
    (a, b) =>
      relevance(b, term) - relevance(a, term) ||
      b.citationCount - a.citationCount,
  );
  const selected = mergePapers([
    ...ranked.filter((p) => p.source === "arxiv").slice(0, 6),
    ...recent.slice(0, 4),
    ...ranked,
  ]).slice(0, 15);
  const followups: Citation[] = [];
  const deadline = Date.now() + 41000;
  for (const p of selected.filter((p) => p.source === "arxiv").slice(0, 10)) {
    if (Date.now() >= deadline) break;
    const body = await extractPaper(p, seed, deadline);
    if (body?.contexts.length)
      followups.push({
        paper: { ...p, passages: body.passages },
        contexts: body.contexts,
        intents: [],
        isInfluential: false,
        origin: body.origin,
      });
  }
  return {
    provider: "keyword",
    seed,
    seedSource: known
      ? "s2"
      : previous || matched.length
        ? "llm-verified"
        : "fallback",
    englishTerm: term,
    followups,
    open: { survey: surveyPaper, related: selected, arxiv: latest },
  };
}
