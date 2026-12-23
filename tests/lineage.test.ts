import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { GET } from "@/app/api/lineage/route";
test("BatchNorm retries 429, filters, ranks and caches", async (t) => {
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
  assert.equal(body.followups[0].paper.id, "22");
  await GET(req);
  assert.equal(n, 5);
});
