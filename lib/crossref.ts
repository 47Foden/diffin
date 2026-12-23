import { load } from "cheerio/slim";
import { optional } from "./cache";
import { request } from "./http";
import type { Paper } from "@/types";
type Work = {
  DOI: string;
  title?: string[];
  published?: { "date-parts": number[][] };
  abstract?: string;
  "container-title"?: string[];
  "is-referenced-by-count"?: number;
  type: string;
};
export function searchCrossref(query: string, rows = 15) {
  return optional<Paper[]>(
    "crossref:" + query + ":" + rows,
    async () => {
      const params = new URLSearchParams({
        "query.title": query,
        rows: String(rows),
      });
      const res = await request("https://api.crossref.org/works?" + params, {
        signal: AbortSignal.timeout(8000),
      });
      const works: Work[] = (await res.json()).message.items;
      return works.flatMap((w): Paper[] => {
        const year = w.published?.["date-parts"]?.[0]?.[0],
          title = w.title?.[0]?.trim();
        if (
          !year ||
          !title ||
          !w.DOI ||
          ![
            "journal-article",
            "proceedings-article",
            "posted-content",
          ].includes(w.type)
        )
          return [];
        return [
          {
            id: w.DOI,
            doi: w.DOI,
            title,
            year,
            abstract: load(w.abstract || "")
              .text()
              .trim(),
            venue:
              w.type === "posted-content"
                ? ""
                : w["container-title"]?.[0] || "",
            citationCount: w["is-referenced-by-count"] || 0,
            source: "crossref",
            url: "https://doi.org/" + encodeURI(w.DOI),
          },
        ];
      });
    },
    [],
    1,
  );
}
