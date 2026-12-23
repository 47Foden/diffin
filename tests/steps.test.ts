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
