import { get, set, hash } from "./cache";
import { request } from "./http";
import type { Paper, Citation } from "@/types";
type Raw = Partial<Paper> & { paperId: string };
function paper(p: Raw): Paper {
  return {
    id: p.paperId,
    title: p.title || "",
    year: p.year || 0,
    citationCount: p.citationCount || 0,
    abstract: p.abstract || "",
    venue: p.venue || "",
    source: "s2",
    url: p.url || "https://www.semanticscholar.org/paper/" + p.paperId,
  };
}
const fields = "title,year,citationCount,abstract,venue,url";
async function s2<T>(path: string): Promise<T[]> {
  const key = process.env.S2_API_KEY;
  const res = await request(
    "https://api.semanticscholar.org/graph/v1/paper/" + path,
    { headers: key ? { "x-api-key": key } : {} },
    3,
  );
  return (await res.json()).data || [];
}
export const byCount = (a: Paper, b: Paper) =>
  b.citationCount - a.citationCount;
export async function search(q: string) {
  const k = "search-" + hash(q);
  const hit = await get<Paper[]>(k);
  if (hit) return hit;
  const rows = (
    await s2<Raw>("search?query=" + encodeURIComponent(q) + "&fields=" + fields)
  )
    .filter((x) => x.paperId && x.title)
    .map(paper)
    .sort(byCount);
  if (rows.length) await set(k, rows);
  return rows;
}
export async function citations(id: string) {
  const k = "citations-" + hash(id);
  const hit = await get<Citation[]>(k);
  if (hit) return hit;
  const raw = await s2<Omit<Citation, "paper"> & { citingPaper: Raw }>(
    encodeURIComponent(id) +
      "/citations?fields=contexts,intents,isInfluential," +
      fields +
      "&limit=100",
  );
  const rows = raw
    .filter(
      (x) =>
        x.citingPaper?.paperId &&
        x.isInfluential === true &&
        x.intents?.includes("methodology"),
    )
    .map(({ citingPaper, contexts, intents, isInfluential }) => ({
      paper: paper(citingPaper),
      contexts: contexts || [],
      intents,
      isInfluential,
    }))
    .sort((a, b) => byCount(a.paper, b.paper))
    .slice(0, 20);
  await set(k, rows);
  return rows;
}
export async function lineage(concept: string) {
  const k = "lineage-" + concept;
  const hit = await get<{ seed: Paper; followups: Citation[] }>(k);
  if (hit) return hit;
  const seed = (await search(concept))[0];
  if (!seed) return null;
  const result = { seed, followups: await citations(seed.id) };
  await set(k, result);
  return result;
}
import { optional } from "./cache";
const year = new Date().getFullYear();
export const findSurvey = (concept: string) =>
  optional<Paper | null>(
    "survey:" + concept + year,
    async () =>
      (await search(concept + " survey")).find(
        (p) =>
          p.year >= year - 2 &&
          p.year <= year &&
          /survey|review|overview/i.test(p.title),
      ) || null,
    null,
  );
export function findFrontier(citations: Citation[]) {
  const score = (p: Paper) => p.citationCount / (year - p.year + 1);
  return citations
    .map((c) => c.paper)
    .filter((p) => p.year >= year - 1 && p.year <= year)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}
