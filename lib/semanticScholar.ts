import { get, set, hash } from "./cache";
import { request, sleep } from "./http";
import type { Paper, Citation } from "@/types";
import { normalize } from "./openreview";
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
let nextRequest = 0;
async function s2<T>(path: string): Promise<T[]> {
  const delay = Math.max(0, nextRequest - Date.now());
  nextRequest = Date.now() + delay + 1000;
  if (delay) await sleep(delay);
  const key = process.env.S2_API_KEY;
  const res = await request(
    "https://api.semanticscholar.org/graph/v1/paper/" + path,
    { headers: key ? { "x-api-key": key } : {} },
    // Without a key the shared pool is often busy: fail fast and let the caller fall back.
    key ? 3 : 0,
  );
  return (await res.json()).data || [];
}
export const byCount = (a: Paper, b: Paper) =>
  b.citationCount - a.citationCount;
export async function search(q: string) {
  const k = "search-" + hash(q);
  const hit = await get<Paper[]>(k, 1);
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
/**
 * Citing papers that use the seed's method. S2 returns citations in no useful order, so read
 * a larger page and keep those that are influential or cite it for its method.
 */
export async function citations(id: string) {
  const k = "citations-v2-" + hash(id);
  const hit = await get<Citation[]>(k, 30);
  if (hit) return hit;
  const raw = await s2<Omit<Citation, "paper"> & { citingPaper: Raw }>(
    encodeURIComponent(id) +
      "/citations?fields=contexts,intents,isInfluential," +
      fields +
      "&limit=300",
  );
  const rows = raw
    .filter(
      (x) =>
        x.citingPaper?.paperId &&
        (x.isInfluential === true || x.intents?.includes("methodology")),
    )
    .map(({ citingPaper, contexts, intents, isInfluential }) => ({
      paper: paper(citingPaper),
      contexts: contexts || [],
      intents: intents || [],
      isInfluential: !!isInfluential,
    }))
    .sort(
      (a, b) =>
        Number(b.isInfluential) - Number(a.isInfluential) ||
        byCount(a.paper, b.paper),
    )
    .slice(0, 20);
  await set(k, rows);
  return rows;
}
/** How a paper cites the seed (contexts, intents), or null when it does not cite it. */
async function referenceTo(id: string, seedId: string) {
  const refs = await s2<{
    citedPaper?: { paperId?: string };
    contexts?: string[];
    intents?: string[];
    isInfluential?: boolean;
  }>(
    encodeURIComponent(id) +
      "/references?fields=contexts,intents,isInfluential,paperId&limit=1000",
  );
  return refs.find((r) => r.citedPaper?.paperId === seedId) || null;
}
/**
 * The lineage the LLM proposed, checked on Semantic Scholar: the title must exist exactly,
 * and the paper's reference list tells whether (and how) it cites the seed.
 */
export async function proposedOnS2(
  successors: { title: string; hypothesis: string }[],
  seed: Paper,
): Promise<Citation[]> {
  const k = "proposed-s2-v1-" + hash(JSON.stringify([seed.id, successors]));
  const hit = await get<Citation[]>(k, 30);
  if (hit) return hit;
  const rows: Citation[] = [];
  for (const s of successors) {
    try {
      const p = (await search(s.title)).find(
        (x) => normalize(x.title) === normalize(s.title),
      );
      if (!p || p.id === seed.id || p.year < seed.year - 1) continue;
      const ref = await referenceTo(p.id, seed.id);
      rows.push({
        paper: p,
        contexts: ref?.contexts || [],
        intents: ref?.intents || [],
        isInfluential: !!ref?.isInfluential,
        proposedBy: "llm",
        cites: !!ref,
        ...(s.hypothesis ? { hypothesis: s.hypothesis } : {}),
      });
    } catch (e) {
      console.warn("S2 proposal check", s.title, String(e));
    }
  }
  await set(k, rows);
  return rows;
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
    .filter((p) => p.year >= year - 2 && p.year <= year)
    .sort((a, b) => score(b) - score(a))
    .slice(0, 3);
}
