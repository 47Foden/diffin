import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { GET } from "@/app/api/collect/route";
test("collect merges survey, arXiv, frontier and exact public reviews", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.S2_API_KEY = "unit";
  delete process.env.LLM_API_KEY;
  const year = new Date().getFullYear();
  const paper = { paperId: "s", title: "Attention!", year, citationCount: 4 };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("arxiv.org"))
      return new Response(
        "<feed><entry><id>https://arxiv.org/abs/123</id><title>A</title><published>2025-01</published></entry></feed>",
      );
    if (url.includes("openreview"))
      return Response.json({
        notes: url.includes("forum=")
          ? [
              { id: "r", invitations: ["x/Official_Review"], content: {} },
              { id: "x", invitations: ["Comment"] },
            ]
          : [
              {
                id: "a",
                forum: "a",
                content: { title: { value: "attention" } },
              },
            ],
      });
    return Response.json({
      data: url.includes("citations?")
        ? [
            {
              citingPaper: { ...paper, paperId: "f", title: "Other" },
              intents: ["methodology"],
              contexts: ["cited"],
              isInfluential: true,
            },
          ]
        : [url.includes("survey") ? { ...paper, title: "Survey" } : paper],
    });
  });
  const b = await (
    await GET(new Request("http://localhost/api/collect?concept=Attention"))
  ).json();
  assert.equal(b.survey.title, "Survey");
  assert.equal(b.reviews.s.length, 1);
  assert.equal(b.reviews.f, null);
  assert.equal(b.frontier[0].id, "f");
  assert.equal(b.arxiv[0].id, "123");
  assert.deepEqual(b.adoption.s, []);
});
