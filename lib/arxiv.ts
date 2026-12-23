import { XMLParser } from "fast-xml-parser";
import { request, sleep } from "./http";
import { optional } from "./cache";
import type { Paper } from "@/types";
let queue = Promise.resolve(),
  last = 0;
export function searchArxiv(query: string, max = 5) {
  return optional<Paper[]>(
    "arxiv:" + query + ":" + max,
    () => {
      const job = queue.then(async () => {
        await sleep(Math.max(0, last + 3000 - Date.now()));
        last = Date.now();
        const params = new URLSearchParams({
          search_query: 'ti:"' + query.replaceAll('"', "") + '"',
          sortBy: "submittedDate",
          sortOrder: "descending",
          max_results: String(max),
        });
        const response = await request(
          "https://export.arxiv.org/api/query?" + params,
        );
        const feed = new XMLParser({
          processEntities: false,
          isArray: (name) => name === "entry",
        }).parse(await response.text()).feed;
        return (feed?.entry || []).map((p: Record<string, string>): Paper => {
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
      });
      queue = job.then(
        () => {},
        () => {},
      );
      return job;
    },
    [],
  );
}
