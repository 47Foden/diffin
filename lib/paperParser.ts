import { arxivId, serialArxiv } from "./arxiv";
import { request } from "./http";
import { get, set, hash } from "./cache";
import { htmlEvidence, pdfEvidence } from "./citationExtractor";
import type { Paper } from "@/types";
type Extract = {
  contexts: string[];
  passages: string[];
  origin: "html" | "pdf";
};
async function pdfText(bytes: Uint8Array) {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdf.getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: true,
  });
  try {
    const doc = await task.promise,
      parts = [];
    for (let i = 1; i <= Math.min(doc.numPages, 45); i++) {
      const page = await doc.getPage(i),
        text = await page.getTextContent();
      parts.push(
        text.items
          .map((t) => ("str" in t ? t.str + (t.hasEOL ? "\n" : " ") : ""))
          .join(""),
      );
      page.cleanup();
    }
    return parts.join("\n");
  } finally {
    await task.destroy();
  }
}
async function readPaper(id: string, format: "html" | "pdf", deadline: number) {
  return serialArxiv(async () => {
    if (Date.now() >= deadline) throw Error("collection time limit");
    const response = await request("https://arxiv.org/" + format + "/" + id, {
      signal: AbortSignal.timeout(
        Math.min(
          format === "pdf" ? 20000 : 8000,
          Math.max(1, deadline - Date.now()),
        ),
      ),
    });
    const reader = response.body!.getReader(),
      chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 12 * 1024 * 1024) {
        await reader.cancel();
        throw Error("paper exceeds 12 MiB");
      }
      chunks.push(value);
    }
    return new Uint8Array(Buffer.concat(chunks));
  });
}
export async function extractPaper(
  p: Paper,
  seed: Paper,
  deadline: number,
): Promise<Extract | null> {
  if (p.source !== "arxiv" || !arxivId.test(p.id)) return null;
  const key = "body-" + hash([p.id, seed.id, seed.title].join(":"));
  const hit = await get<Extract>(key, p.id.includes("v") ? Infinity : 1);
  if (hit) return hit;
  try {
    const html = new TextDecoder().decode(
      await readPaper(p.id, "html", deadline),
    );
    if (/ltx_bibitem|doc-biblioentry/.test(html)) {
      const result = { ...htmlEvidence(html, seed), origin: "html" as const };
      await set(key, result);
      return result;
    }
  } catch (e) {
    console.warn("arXiv HTML", p.id, String(e));
  }
  if (Date.now() >= deadline) return null;
  try {
    const result = {
      ...pdfEvidence(
        await pdfText(await readPaper(p.id, "pdf", deadline)),
        seed,
      ),
      origin: "pdf" as const,
    };
    await set(key, result);
    return result;
  } catch (e) {
    console.warn("arXiv PDF", p.id, String(e));
    return null;
  }
}

/**
 * The body text of an arXiv paper (HTML version when arXiv has one, else the PDF), without
 * the reference list, for drawing its model and experiments. Null when it cannot be read.
 */
export async function paperBody(id: string): Promise<string | null> {
  const base = id.replace(/v\d+$/, "");
  const key = "fulltext-v1-" + base;
  const hit = await get<{ text: string }>(key, 90);
  if (hit) return hit.text;
  const deadline = Date.now() + 40000;
  let text = "";
  try {
    const html = new TextDecoder().decode(
      await readPaper(base, "html", deadline),
    );
    if (/ltx_document|ltx_page_main/.test(html)) {
      const { load } = await import("cheerio");
      const $ = load(html);
      $("script, style, nav, .ltx_bibliography, .ltx_page_footer").remove();
      // Table cells and captions keep their own lines, so numbers stay readable.
      $("td, th").each((_, el) => {
        $(el).append(" | ");
      });
      $("tr, p, h1, h2, h3, h4, figcaption, li").each((_, el) => {
        $(el).append("\n");
      });
      text = $(".ltx_page_main").text() || $("body").text();
    }
  } catch (e) {
    console.warn("arXiv HTML body", base, String(e));
  }
  if (!text) {
    try {
      text = await pdfText(await readPaper(base, "pdf", deadline));
    } catch (e) {
      console.warn("arXiv PDF body", base, String(e));
      return null;
    }
  }
  const cut = text.search(/\n\s*(References|REFERENCES|Bibliography)\s*\n/);
  const body = (cut > 2000 ? text.slice(0, cut) : text)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (body.length < 1500) return null;
  await set(key, { text: body });
  return body;
}
