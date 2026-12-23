import { load } from "cheerio/slim";
import { normalize } from "./openreview";
import type { Paper } from "@/types";
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const headings =
  /introduction|related work|method|approach|experiments?|evaluation|results?|conclusion|limitations?/i;
function matches(text: string, seed: Paper) {
  const title = normalize(seed.title);
  const arxiv =
    seed.source === "arxiv" ? seed.id.split("v")[0] : seed.arxivId || null;
  return (
    (title.length >= 12 && normalize(text).includes(title)) ||
    !!(seed.doi && text.toLowerCase().includes(seed.doi.toLowerCase())) ||
    !!(arxiv && text.includes(arxiv))
  );
}
function excerpts(paragraphs: string[], test: (s: string) => boolean) {
  const sentences = paragraphs.flatMap((p) =>
    clean(p).split(/(?<=[.!?])\s+(?=[A-Z])/),
  );
  return [
    ...new Set(
      sentences.filter((s) => s.length >= 25 && s.length <= 1200 && test(s)),
    ),
  ].slice(0, 3);
}
export function htmlEvidence(html: string, seed: Paper) {
  const $ = load(html);
  $("script,style,nav,footer,annotation").remove();
  const refs = new Set<string>();
  $(
    ".ltx_bibitem[id], [role=doc-biblioentry][id], .ltx_bibliography li[id]",
  ).each((_, el) => {
    const row = $(el);
    if (
      matches(
        row.text() +
          " " +
          row
            .find("a")
            .map((_, a) => $(a).attr("href"))
            .get()
            .join(" "),
        seed,
      )
    )
      refs.add(row.attr("id")!);
  });
  $(".ltx_bibliography, [role=doc-bibliography], .ltx_bibitem").remove();
  const cited: string[] = [],
    passages: string[] = [];
  $("p").each((_, el) => {
    const p = $(el);
    const links = p
      .find("a[href]")
      .filter((_, a) => refs.has($(a).attr("href")!.split("#")[1]));
    if (links.length) {
      links.each((_, a) => {
        $(a).before("⟦ref⟧");
      });
      cited.push(p.text());
    }
    const text = clean(p.text().replaceAll("⟦ref⟧", ""));
    const heading = p.closest("section").find("h2,h3,h4").first().text();
    if (headings.test(heading) && text.length > 60 && text.length < 1200) {
      const key = heading.toLowerCase();
      if (!passages.some((x) => x.startsWith(key + " · ")))
        passages.push(key + " · " + text);
    }
  });
  return {
    contexts: excerpts(cited, (s) => s.includes("⟦ref⟧")).map((s) =>
      s.replaceAll("⟦ref⟧", ""),
    ),
    passages: passages.slice(0, 6),
  };
}
export function pdfEvidence(text: string, seed: Paper) {
  const split = text.search(
    /(?:^|\n)\s*(?:\d+\.?\s*)?(?:references|bibliography)\s*\n/i,
  );
  if (split < 0) return { contexts: [], passages: [] };
  const body = text.slice(0, split);
  const refs = text.slice(split).split(/\n(?=\s*\[\d+\])/);
  const numbers = new Set(
    refs.flatMap((ref) => {
      const id = ref.trim().match(/^\[(\d+)\]/)?.[1];
      return id && matches(ref, seed) ? [id] : [];
    }),
  );
  const contexts = excerpts(body.split(/\n\n/), (sentence) =>
    [...sentence.matchAll(/\[([\d, ]+)\]/g)].some((m) =>
      m[1].split(",").some((n) => numbers.has(n.trim())),
    ),
  );
  const parts = body.split(/\n(?=\d+\.?\s+[A-Z])/);
  return {
    contexts,
    passages: parts
      .filter((p) => headings.test(p.split("\n")[0]))
      .slice(0, 6)
      .map((p) => clean(p).slice(0, 900)),
  };
}
