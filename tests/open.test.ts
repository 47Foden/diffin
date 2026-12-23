import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { htmlEvidence, pdfEvidence } from "@/lib/citationExtractor";
import { lineage } from "@/lib/lineage";
import { POST } from "@/app/api/card/route";
import { mergePapers } from "@/lib/openLineage";
import type { Paper } from "@/types";
const seed: Paper = {
  title: "Research in Useful Methods",
  year: 2019,
  id: "1901.12345v1",
  abstract: "example",
  venue: "",
  citationCount: 0,
  url: "https://arxiv.org/abs/1901.12345",
  source: "arxiv",
};
const html =
  '<section><h2>Methods</h2><p>We extend the earlier method <a href="#b1">[1]</a> with a new training setup and model. Another sentence discusses something else.</p><p>A separate method cites <a href="#b2">[2]</a> instead.</p></section><ul class="ltx_bibliography"><li id="b1" class="ltx_bibitem">Research in useful methods.</li><li id="b2" class="ltx_bibitem">Other source</li></ul>';
test("HTML and PDF require a resolved citation, not a title mention", () => {
  const r = htmlEvidence(html, seed);
  assert.deepEqual(r.contexts, [
    "We extend the earlier method [1] with a new training setup and model.",
  ]);
  assert.equal(r.passages.length, 1);
  assert.deepEqual(htmlEvidence(html.replace("#b1", "#b2"), seed).contexts, []);
  const text =
    "We extend the earlier method [1, 3] for training. This text does not cite that paper [2].\nReferences\n[1] Research in Useful Methods.\n[2] Other work.";
  assert.deepEqual(pdfEvidence(text, seed).contexts, [
    "We extend the earlier method [1, 3] for training.",
  ]);
  assert.deepEqual(
    pdfEvidence(text.replace("[1, 3]", "[2]"), seed).contexts,
    [],
  );
});
test("metadata enrichment preserves arXiv source and early date", () => {
  const papers = mergePapers([
    {
      ...seed,
      source: "crossref",
      title: seed.title + "!",
      year: 2021,
      doi: "10.1/test",
      venue: "Journal",
      citationCount: 89,
    },
    seed,
  ]);
  assert.deepEqual(papers, [
    { ...seed, venue: "Journal", citationCount: 89, doi: "10.1/test" },
  ]);
});
test("missing S2 key, exhausted 429s and cached open lineage work without fabricated signals", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  delete process.env.S2_API_KEY;
  delete process.env.LLM_API_KEY;
  let s2 = 0;
  const mock = t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("semanticscholar")) {
      s2++;
      return new Response("", { status: 429, headers: { "retry-after": "0" } });
    }
    if (url.includes("crossref")) return new Response("", { status: 503 });
    if (url.includes("openreview")) return Response.json({ notes: [] });
    if (url.includes("openalex")) return Response.json({ results: [] });
    if (url.includes("/html/")) return new Response(html);
    assert.ok(url.includes("export.arxiv.org"));
    return new Response(
      "<feed><entry><id>https://arxiv.org/abs/1901.12345v1</id><title>Research in Useful Methods</title><published>2019-01</published></entry><entry><id>https://arxiv.org/abs/2201.12345v1</id><title>Extensions to Research in Useful Methods</title><published>2022-01</published></entry></feed>",
    );
  });
  const result = await lineage(seed.title);
  assert.equal(result?.provider, "keyword");
  // Without a key Semantic Scholar is tried once, without retries.
  assert.equal(s2, 1);
  assert.equal(result?.followups[0].origin, "html");
  assert.equal(result?.followups[0].isInfluential, false);
  const calls = mock.mock.calls.length;
  await lineage(seed.title);
  assert.equal(mock.mock.calls.length, calls);
  process.env.S2_API_KEY = "unit";
  const r = await POST(
    new Request("http://localhost/api/card", {
      method: "POST",
      body: JSON.stringify({ concept: seed.title, purpose: "flow" }),
    }),
  );
  assert.equal(s2, 5);
  assert.equal(r.status, 422);
  const body = await r.json();
  assert.equal(body.discovery.related[0].id, "2201.12345v1");
});
