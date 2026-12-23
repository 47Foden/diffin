import { XMLParser } from "fast-xml-parser";
import { request, sleep } from "./http";
import { optional } from "./cache";
import type { Paper } from "@/types";
let queue = Promise.resolve(),
  last = 0;
// Keep the response body in the queue too. A failed fetch must not poison subsequent jobs.
export function serialArxiv<T>(run: () => Promise<T>) {
  const job = queue.then(async () => {
    await sleep(Math.max(0, last + 3000 - Date.now()));
    last = Date.now();
    return run();
  });
  queue = job.then(
    () => {},
    () => {},
  );
  return job;
}
export const arxivId = /^\d{4}\.\d{4,5}(?:v\d+)?$/;
export function searchArxiv(
  query: string,
  max = 5,
  mode: "latest" | "relevant" | "title" | "survey" = "latest",
) {
  const phrase = query.replaceAll('"', "").trim();
  const search =
    mode === "survey"
      ? 'all:"' + phrase + '" AND (ti:survey OR ti:review OR ti:overview)'
      : (mode === "title" ? "ti" : "all") + ':"' + phrase + '"';
  const params = new URLSearchParams({
    search_query: search,
    sortBy:
      mode === "latest" || mode === "survey" ? "submittedDate" : "relevance",
    sortOrder: "descending",
    max_results: String(max),
  });
  return optional<Paper[]>(
    "arxiv:" + params,
    () =>
      serialArxiv(async () => {
        const response = await request(
          "https://export.arxiv.org/api/query?" + params,
          { signal: AbortSignal.timeout(8000) },
        );
        const feed = new XMLParser({
          processEntities: false,
          isArray: (name) => name === "entry",
        }).parse(await response.text()).feed;
        return (feed?.entry || [])
          .filter(
            (p: Record<string, string>) =>
              p.id && p.title && p.published && !p.id.includes("/api/errors"),
          )
          .map((p: Record<string, string>): Paper => {
            const id = p.id.split("/").pop()!;
            return {
              id,
              title: p.title.replace(/\s+/g, " "),
              abstract: p.summary || "",
              year: Number(p.published.slice(0, 4)),
              citationCount: 0,
              venue: "",
              url: "https://arxiv.org/abs/" + id,
              source: "arxiv",
            };
          });
      }),
    [],
    mode === "title" ? 90 : mode === "survey" ? 30 : 1,
  );
}
