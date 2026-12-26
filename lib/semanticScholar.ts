import { get, set, hash } from "./cache";
import { request, sleep } from "./http";
import type { Paper, Citation } from "@/types";
import { normalize } from "./openreview";
import { sameTitle } from "./titles";
type Raw = Partial<Paper> & {
  paperId: string;
  externalIds?: { ArXiv?: string } | null;
};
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
    ...(p.externalIds?.ArXiv ? { arxivId: p.externalIds.ArXiv } : {}),
  };
}
const fields = "title,year,citationCount,abstract,venue,url,externalIds";
let nextRequest = 0;
const key = () => process.env.S2_API_KEY?.trim() || "";
/** Every S2 call goes through here: one request per second (the key's limit), key in x-api-key. */
export async function s2json<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const delay = Math.max(0, nextRequest - Date.now());
  nextRequest = Date.now() + delay + 1050;
  if (delay) await sleep(delay);
  const res = await request(
    url,
    {
      ...init,
      headers: {
        ...(key() ? { "x-api-key": key() } : {}),
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
    },
    // Without a key the shared pool is often busy: fail fast and let the caller fall back.
    key() ? 3 : 0,
  );
  return res.json();
}
const graph = "https://api.semanticscholar.org/graph/v1/paper/";
async function s2<T>(path: string): Promise<T[]> {
  return (await s2json<{ data?: T[] }>(graph + path)).data || [];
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
export async function citations(id: string, keep = 20) {
  const k = "citations-v2-" + hash(id) + (keep === 20 ? "" : ":" + keep);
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
    .slice(0, keep);
  await set(k, rows);
  return rows;
}
export type Reference = {
  paperId: string;
  contexts: string[];
  intents: string[];
  isInfluential: boolean;
};
/** The papers a paper cites (its reference list), with how it cites each. */
export async function referencesOf(id: string): Promise<Reference[]> {
  const k = "references-v1-" + hash(id);
  const hit = await get<Reference[]>(k, 30);
  if (hit) return hit;
  const rows = (
    await s2<{
      citedPaper?: { paperId?: string };
      contexts?: string[];
      intents?: string[];
      isInfluential?: boolean;
    }>(
      encodeURIComponent(id) +
        "/references?fields=contexts,intents,isInfluential,paperId&limit=1000",
    )
  )
    .filter((r) => r.citedPaper?.paperId)
    .map((r) => ({
      paperId: r.citedPaper!.paperId!,
      contexts: r.contexts || [],
      intents: r.intents || [],
      isInfluential: !!r.isInfluential,
    }));
  await set(k, rows);
  return rows;
}
/** How a paper cites the seed (contexts, intents), or null when it does not cite it. */
async function referenceTo(id: string, seedId: string) {
  return (await referencesOf(id)).find((r) => r.paperId === seedId) || null;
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
      const p = (await search(s.title)).find((x) =>
        sameTitle(x.title, s.title),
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

/** Papers S2's recommender finds similar to the seed, from all of computer science. */
export async function recommend(
  id: string,
  limit = 50,
  from: "all-cs" | "recent" = "all-cs",
) {
  const k =
    "recommend-v1-" +
    hash(id + ":" + limit + (from === "all-cs" ? "" : ":" + from));
  const hit = await get<Paper[]>(k, 7);
  if (hit) return hit;
  const body = await s2json<{ recommendedPapers?: Raw[] }>(
    "https://api.semanticscholar.org/recommendations/v1/papers/forpaper/" +
      encodeURIComponent(id) +
      "?from=" +
      from +
      "&limit=" +
      limit +
      "&fields=" +
      fields,
  );
  const rows = (body.recommendedPapers || [])
    .filter((x) => x.paperId && x.title && x.year)
    .map(paper);
  await set(k, rows);
  return rows;
}

export function cosine(a: number[], b: number[]) {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * SPECTER2 similarity of each paper to the seed and S2's TLDR, in one batch request.
 * Papers without an embedding keep no similarity.
 */
export async function enrich(seed: Paper, papers: Paper[]) {
  const ids = [...new Set([seed.id, ...papers.map((p) => p.id)])].slice(0, 400);
  const k = "enrich-v1-" + hash(ids.join(","));
  type Row = {
    paperId: string;
    embedding?: { vector?: number[] } | null;
    tldr?: { text?: string } | null;
  } | null;
  let rows = await get<Row[]>(k, 30);
  if (!rows) {
    rows = await s2json<Row[]>(
      graph + "batch?fields=embedding.specter_v2,tldr",
      { method: "POST", body: JSON.stringify({ ids }) },
    );
    await set(k, rows);
  }
  const byId = new Map(rows.filter(Boolean).map((r) => [r!.paperId, r!]));
  const origin = byId.get(seed.id)?.embedding?.vector;
  const add = (p: Paper): Paper => {
    const r = byId.get(p.id);
    const v = r?.embedding?.vector;
    return {
      ...p,
      ...(r?.tldr?.text ? { tldr: r.tldr.text } : {}),
      ...(origin && v && p.id !== seed.id
        ? { similarity: Math.round(cosine(origin, v) * 1000) / 1000 }
        : {}),
    };
  };
  return { seed: add(seed), papers: papers.map(add) };
}

/** Search limited to a publication-year range such as "2025-" (S2's year filter). */
export async function searchYears(q: string, years: string, limit = 30) {
  const k = "search-years-v1-" + hash(q + "|" + years + "|" + limit);
  const hit = await get<Paper[]>(k, 3);
  if (hit) return hit;
  const rows = (
    await s2<Raw>(
      "search?query=" +
        encodeURIComponent(q) +
        "&year=" +
        encodeURIComponent(years) +
        "&limit=" +
        limit +
        "&fields=" +
        fields,
    )
  )
    .filter((x) => x.paperId && x.title && x.year)
    .map(paper);
  await set(k, rows);
  return rows;
}

/** Papers a survey cites, with whether the survey cites them as influential. */
export async function surveyReferences(id: string, limit = 300) {
  const k = "survey-refs-v1-" + hash(id + ":" + limit);
  const hit = await get<{ paper: Paper; isInfluential: boolean }[]>(k, 30);
  if (hit) return hit;
  const rows = (
    await s2<{ citedPaper?: Raw; isInfluential?: boolean }>(
      encodeURIComponent(id) +
        "/references?fields=isInfluential," +
        fields +
        "&limit=" +
        limit,
    )
  )
    .filter(
      (r) => r.citedPaper?.paperId && r.citedPaper.title && r.citedPaper.year,
    )
    .map((r) => ({
      paper: paper(r.citedPaper!),
      isInfluential: !!r.isInfluential,
    }));
  await set(k, rows);
  return rows;
}

export type Vector = { vector?: number[]; tldr?: string };
/**
 * SPECTER2 vectors and TLDRs by paper ID. Each ID is cached on its own, so later steps
 * fetch only the new ones (one batch request, up to 500 IDs).
 */
export async function vectors(ids: string[]): Promise<Map<string, Vector>> {
  const out = new Map<string, Vector>();
  const missing: string[] = [];
  for (const id of [...new Set(ids)]) {
    const hit = await get<Vector>("vec-v1-" + hash(id), 90);
    if (hit) out.set(id, hit);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += 500) {
    const batch = missing.slice(i, i + 500);
    type Row = {
      paperId: string;
      embedding?: { vector?: number[] } | null;
      tldr?: { text?: string } | null;
    } | null;
    const rows = await s2json<Row[]>(
      graph + "batch?fields=embedding.specter_v2,tldr",
      { method: "POST", body: JSON.stringify({ ids: batch }) },
    );
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r?.paperId) continue;
      const v: Vector = {
        ...(r.embedding?.vector ? { vector: r.embedding.vector } : {}),
        ...(r.tldr?.text ? { tldr: r.tldr.text } : {}),
      };
      out.set(r.paperId, v);
      await set("vec-v1-" + hash(r.paperId), v);
    }
  }
  return out;
}

/** Paper details for a list of IDs, in one batch request. */
export async function papersById(ids: string[]): Promise<Paper[]> {
  const unique = [...new Set(ids)].slice(0, 500);
  if (!unique.length) return [];
  const k = "papers-v1-" + hash(unique.join(","));
  const hit = await get<Paper[]>(k, 30);
  if (hit) return hit;
  const rows = await s2json<(Raw | null)[]>(graph + "batch?fields=" + fields, {
    method: "POST",
    body: JSON.stringify({ ids: unique }),
  });
  const papers = (Array.isArray(rows) ? rows : [])
    .filter((x): x is Raw => !!x?.paperId && !!x.title && !!x.year)
    .map(paper);
  await set(k, papers);
  return papers;
}
