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
        Math.min(7000, Math.max(1, deadline - Date.now())),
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
