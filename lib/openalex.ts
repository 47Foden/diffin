import { request } from "./http";
import { optional } from "./cache";
import { normalize } from "./openreview";
import type { Paper } from "@/types";

/**
 * OpenAlex: a citation graph that also answers without an API key
 * (with a small daily budget). Set OPENALEX_API_KEY for the free larger budget.
 */
const base = "https://api.openalex.org";
const fields =
  "id,doi,title,publication_year,cited_by_count,abstract_inverted_index,referenced_works,primary_location,locations";

type Location = {
  landing_page_url?: string | null;
  pdf_url?: string | null;
  source?: { display_name?: string | null } | null;
};
export type Work = {
  id: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  cited_by_count?: number;
  abstract_inverted_index?: Record<string, number[]> | null;
  referenced_works?: string[];
  primary_location?: Location | null;
  locations?: Location[];
};

/** OpenAlex stores abstracts as word → positions. Put the words back in order. */
export function restoreAbstract(index?: Record<string, number[]> | null) {
  if (!index) return "";
  const words: string[] = [];
  for (const [word, positions] of Object.entries(index))
    for (const i of positions) words[i] = word;
  return words.filter(Boolean).join(" ");
}

const shortId = (id: string) => id.split("/").pop() || id;
const preprint = /arxiv|biorxiv|medrxiv|ssrn|research square|preprints/i;

function arxivOf(w: Work) {
  const doi = w.doi?.match(/10\.48550\/arxiv\.(\d{4}\.\d{4,5})/i)?.[1];
  if (doi) return doi;
  for (const l of [w.primary_location, ...(w.locations || [])]) {
    const m = (l?.landing_page_url || l?.pdf_url || "").match(
      /arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/,
    );
    if (m) return m[1];
  }
  return undefined;
}

export function toPaper(w: Work): Paper {
  const doi = w.doi?.replace(/^https?:\/\/doi\.org\//i, "") || undefined;
  const arxivId = arxivOf(w);
  const venue = w.primary_location?.source?.display_name || "";
  return {
    id: shortId(w.id),
    title: (w.title || "").replace(/\s+/g, " ").trim(),
    year: w.publication_year || 0,
    abstract: restoreAbstract(w.abstract_inverted_index),
    citationCount: w.cited_by_count || 0,
    // A preprint server is not a peer-reviewed venue.
    venue: preprint.test(venue) ? "" : venue,
    url: arxivId
      ? "https://arxiv.org/abs/" + arxivId
      : doi
        ? "https://doi.org/" + encodeURI(doi)
        : "https://openalex.org/" + shortId(w.id),
    source: "openalex",
    doi,
    arxivId,
    refs: (w.referenced_works || []).map(shortId),
  };
}

async function works(params: Record<string, string>): Promise<Paper[]> {
  const q = new URLSearchParams({ ...params, select: fields });
  const key = process.env.OPENALEX_API_KEY;
  if (key) q.set("api_key", key);
  const res = await request(base + "/works?" + q, {
    signal: AbortSignal.timeout(10000),
  });
  return ((await res.json()).results || [])
    .map(toPaper)
    .filter((p: Paper) => p.title && p.year);
}

// OpenAlex filter values cannot contain commas, colons or pipes.
const clean = (s: string) =>
  s.replace(/[,:|]/g, " ").replace(/\s+/g, " ").trim();

export const searchWorks = (query: string, n = 10) =>
  optional<Paper[]>(
    "openalex-search:" + query + ":" + n,
    () =>
      works({
        search: clean(query),
        sort: "cited_by_count:desc",
        "per-page": String(n),
      }),
    [],
    1,
  );

/** Only works whose normalized title equals the requested title. */
export async function findByTitle(title: string) {
  const rows = await optional<Paper[]>(
    "openalex-title:" + title,
    () => works({ filter: "title.search:" + clean(title), "per-page": "5" }),
    [],
    90,
  );
  return rows
    .filter((p) => normalize(p.title) === normalize(title))
    .sort((a, b) => b.citationCount - a.citationCount);
}

export const citingWorks = (id: string, n = 50) =>
  optional<Paper[]>(
    "openalex-cites:" + id + ":" + n,
    () =>
      works({
        filter: "cites:" + id,
        sort: "cited_by_count:desc",
        "per-page": String(n),
      }),
    [],
    30,
  );
