import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolveSeed } from "@/lib/steps/queries";
const llm = (x: unknown) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(x) } }] });
test("L2 retries malformed JSON and excludes a more cited wrong title", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.LLM_API_KEY = "test";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string) =>
    url.includes("openai")
      ? llm(
          ++calls === 1
            ? {}
            : {
                englishTerm: "Attention",
                queries: ["attention"],
                seedCandidates: [
                  { title: "Attention Is All You Need", year: 2017 },
                ],
              },
        )
      : Response.json({
          data: [
            { title: "Another", paperId: "a", citationCount: 999 },
            {
              title: "Attention is all you need!",
              paperId: "b",
              citationCount: 5,
            },
          ],
        }),
  );
  const out = await resolveSeed("어텐션");
  assert.equal(calls, 2);
  assert.equal(out?.seed.id, "b");
  assert.equal(out?.seedSource, "llm-verified");
});
import { classifyRelations } from "@/lib/steps/relations";
import type { Paper } from "@/types";
const seed: Paper = {
  id: "s",
  title: "Origin",
  abstract: "",
  year: 2010,
  citationCount: 1,
  url: "",
  venue: "",
  source: "s2",
};
test("L3 batches 20 by five and removes invented evidence", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.LLM_API_KEY = "test";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const batch = JSON.parse(
      JSON.parse(String(init.body)).messages[1].content,
    ).batch;
    calls++;
    assert.equal(batch.length, 5);
    return llm({
      items: batch.map(({ id }: { id: string }) => ({
        paperId: id,
        relation: "확장",
        changed: "변화",
        reason: "한계",
        evidence: [id === "0" ? "fake" : "real"],
      })),
    });
  });
  const list = Array.from({ length: 21 }, (_, i) => ({
    paper: { ...seed, id: String(i) },
    isInfluential: true,
    contexts: ["real"],
    intents: [],
  }));
  const rows = await classifyRelations(seed, list);
  await classifyRelations(seed, list);
  assert.equal(calls, 4);
  assert.equal(rows[0].relation, "단순 언급");
  assert.equal(rows[1].relation, "확장");
  assert.equal(rows.length, 20);
});
