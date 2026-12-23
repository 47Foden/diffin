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
import { buildTimeline } from "@/lib/select";
import { findFrontier } from "@/lib/semanticScholar";
test("timeline fills at most five slots per purpose, relaxes only when short", () => {
  const year = new Date().getFullYear();
  const cs = [8, 6, 4, 1, 0].map((age, i) => ({
    paper: { ...seed, id: String(i), venue: "ICML", year: year - age },
    contexts: [],
    intents: [],
    isInfluential: true,
  }));
  const rs = cs.map((c) => ({
    paperId: c.paper.id,
    changed: "",
    reason: "",
    relation: "대체" as const,
    evidence: ["quote"],
  }));
  for (const purpose of ["flow", "latest"] as const) {
    const nodes = buildTimeline(
      seed,
      cs,
      rs,
      null,
      findFrontier(cs),
      {},
      {},
      purpose,
    );
    assert.equal(new Set(nodes.map((n) => n.paperId)).size, 5);
    assert.equal(nodes.at(-1)?.role, "최전선");
    const count = (role: string) => nodes.filter((n) => n.role === role).length;
    assert.equal(count("최전선"), purpose === "flow" ? 1 : 2);
    assert.equal(count("전환점"), purpose === "flow" ? 2 : 1);
  }
  // Only low-confidence relations: the card would be too thin, so they fill in, marked as weak.
  const weak = rs.map((r) => ({ ...r, confidence: "low" as const }));
  const small = buildTimeline(
    seed,
    cs.slice(0, 3),
    weak,
    null,
    [],
    {},
    {},
    "flow",
  );
  assert.equal(small.length, 4);
  assert.ok(small.slice(1).every((n) => n.relaxed));
});
import { writeCard } from "@/lib/steps/card";
test("L4 validates complete summaries and rejects missing first layer references", async (t) => {
  process.env.LLM_API_KEY = "test";
  const evidenceIds = ["E1", "fake"];
  const row = {
    paperId: "s",
    role: "원조" as const,
    summary: {
      background: "정보 없음",
      setup: "정보 없음",
      baseline: "정보 없음",
      results: "정보 없음",
      limitations: "정보 없음",
    },
    limitationSource: null,
    evidenceIds,
  };
  const generated = {
    layer1: { text: "변화", evidenceIds },
    layer2: {
      problem: "문제",
      solution: "해법",
      terms: [],
      quiz: { question: "문제", answer: true, explain: "해설" },
      evidenceIds,
    },
    layer4: [row],
  };
  t.mock.method(globalThis, "fetch", async () => llm(generated));
  const run = () =>
    writeCard("A", buildTimeline(seed, [], [], null, [], {}, {}, "flow"), [
      { id: "E1", type: "paper", paperId: "s", text: "text", url: "" },
    ]);
  const card = await run();
  assert.deepEqual(card?.layer4[0].evidenceIds, ["E1"]);
  assert.deepEqual(card?.layer2?.quiz, generated.layer2.quiz);
  // Without its own evidence the headline falls back to the papers' evidence…
  generated.layer1.evidenceIds = ["fake"];
  assert.deepEqual((await run())?.layer1.evidenceIds, ["E1"]);
  // …and a card with no grounded part at all is rejected.
  row.evidenceIds = ["fake"];
  assert.equal(await run(), null);
});
import { POST as chat } from "@/app/api/chat/route";
import { set } from "@/lib/cache";
import { keyFor } from "@/lib/cards";
test("chat only sends six latest entries and excludes outside claims", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.LLM_API_KEY = "test";
  const q = { concept: "A", purpose: "flow" as const };
  await set(keyFor(q), { ...q, evidences: [{ id: "E1" }] });
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.match(url, /openai/);
    assert.equal(
      JSON.parse(JSON.parse(String(init.body)).messages[1].content).history
        .length,
      6,
    );
    return llm({
      inScope: false,
      sentences: [{ text: "unsupported", evidenceIds: ["E2"] }],
    });
  });
  const r = await chat(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        ...q,
        question: "weather?",
        history: Array(8).fill({ role: "user", content: "a" }),
      }),
    }),
  );
  assert.equal(
    (await r.text()).trim(),
    "이 카드의 자료 범위를 벗어난 질문이에요",
  );
});
