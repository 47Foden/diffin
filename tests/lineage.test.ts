import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { GET } from "@/app/api/lineage/route";
test("BatchNorm retries 429, keeps influential or method citations, ranks and caches", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.S2_API_KEY = "unit";
  delete process.env.LLM_API_KEY;
  let n = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (!url.includes("semanticscholar") || url.includes("survey"))
      return Response.json({ data: [], notes: [] });
    assert.equal(new Headers(init.headers).get("x-api-key"), "unit");
    if (++n <= 3)
      return new Response("", { status: 429, headers: { "retry-after": "0" } });
    const row = (i: number) => ({
      title: "paper " + i,
      paperId: String(i),
      citationCount: i,
      year: 2020,
    });
    if (url.includes("search?"))
      return Response.json({ data: [row(1), row(100)] });
    if (url.includes("recommendations"))
      return Response.json({ recommendedPapers: [] });
    if (url.includes("paper/batch")) return Response.json([]);
    if (url.includes("/references")) return Response.json({ data: [] });
    assert.match(url, /100\/citations/);
    return Response.json({
      data: Array.from({ length: 25 }, (_, i) => ({
        citingPaper: row(i),
        isInfluential: i !== 24,
        intents: [i === 23 ? "background" : "methodology"],
      })),
    });
  });
  const req = new Request("http://localhost/api/lineage?concept=BatchNorm");
  const body = await (await GET(req)).json();
  assert.equal(body.seed.id, "100");
  assert.equal(body.followups.length, 20);
  // Influential citations first, then by citation count; method-only citations also count.
  assert.equal(body.followups[0].paper.id, "23");
  assert.ok(
    body.followups.every((c: { isInfluential: boolean }) => c.isInfluential),
  );
  // 3 × 429, search, citations, recommendations, embeddings, then reference lists of the
  // top 12 candidates (citation check); the second call is fully cached.
  assert.equal(n, 7 + 12);
  await GET(req);
  assert.equal(n, 7 + 12);
});
