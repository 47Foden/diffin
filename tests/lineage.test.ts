import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { GET } from "@/app/api/lineage/route";
test("BatchNorm retries 429, builds the pool from S2 citations and caches", async (t) => {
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
    // Year-filtered searches (recent papers) return nothing here.
    if (url.includes("search?") && url.includes("&year="))
      return Response.json({ data: [] });
    if (url.includes("search?"))
      return Response.json({ data: [row(1), row(100)] });
    if (url.includes("recommendations"))
      return Response.json({ recommendedPapers: [] });
    if (url.includes("paper/batch")) return Response.json([]);
    if (url.includes("/references")) return Response.json({ data: [] });
    // The origin's citing papers; chained steps (other IDs) have none of their own.
    if (!/paper\/100\/citations/.test(url)) return Response.json({ data: [] });
    return Response.json({
      data: Array.from({ length: 25 }, (_, i) => ({
        citingPaper: row(i),
        isInfluential: i !== 24,
        intents: [i >= 23 ? "background" : "methodology"],
      })),
    });
  });
  const req = new Request("http://localhost/api/lineage?concept=BatchNorm");
  const body = await (await GET(req)).json();
  assert.equal(body.seed.id, "100");
  assert.equal(body.provider, "s2");
  // Influential or method citations only (24 is neither; 23 is influential), all citing the origin.
  const ids = body.followups.map((c: { paper: { id: string } }) => c.paper.id);
  assert.ok(!ids.includes("24"));
  assert.ok(ids.includes("23"));
  assert.ok(body.followups.length <= 25);
  assert.ok(
    body.followups.every(
      (c: { cites: boolean; paper: { refs: string[] } }) =>
        c.cites && c.paper.refs.includes("100"),
    ),
  );
  assert.ok(body.chains.flow.length >= 1);
  // The second call is fully cached.
  const calls = n;
  await GET(req);
  assert.equal(n, calls);
});
