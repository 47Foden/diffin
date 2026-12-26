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
        // Prompts use short aliases; P1 of the first batch is paper "0".
        evidence: [calls === 1 && id === "P1" ? "fake" : "real"],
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
test("L4 writes the headline and each paper separately and never drops the card", async (t) => {
  process.env.LLM_API_KEY = "test";
  const head = {
    layer1: { text: "변화", evidenceIds: ["E1"] },
    layer2: {
      problem: "문제",
      solution: "해법",
      terms: [],
      quiz: { question: "문제", answer: true, explain: "해설" },
      evidenceIds: ["E1"],
    },
  };
  const paper = {
    tldrEn: "We do X.",
    oneLineKo: "바뀐 점",
    flow: { background: "배경", steps: ["1단계"], conclusion: "결론" },
    keyNumbers: [
      {
        metric: "acc",
        baseline: null,
        value: "76.3%",
        unit: "%",
        evidenceId: "E1",
      },
    ],
    evidenceIds: ["E1", "fake"],
  };
  let fail = false;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    if (fail) return new Response("", { status: 500 });
    const system = JSON.parse(String(init.body)).messages[0].content;
    return llm(system.includes("머리말") ? head : paper);
  });
  const evidences = [
    {
      id: "E1",
      type: "paper" as const,
      paperId: "s",
      text: "We propose X. It reaches 76.3% accuracy. It works.",
      url: "",
    },
  ];
  const run = () =>
    writeCard(
      "A",
      buildTimeline(seed, [], [], null, [], {}, {}, "flow"),
      evidences,
    );
  const card = await run();
  assert.deepEqual(card?.layer4[0].evidenceIds, ["E1"]);
  // "76.3%" is read as a number and kept because the evidence contains it.
  assert.deepEqual(
    card?.layer4[0].keyNumbers?.map((k) => k.value),
    [76.3],
  );
  assert.deepEqual(card?.layer2?.quiz, head.layer2.quiz);
  // A headline citing nothing real falls back to the origin's evidence.
  head.layer1.evidenceIds = ["fake"];
  assert.deepEqual((await run())?.layer1.evidenceIds, ["E1"]);
  // If the model fails entirely, the card is built from the paper's own sentences.
  fail = true;
  const auto = await run();
  assert.ok(auto);
  assert.equal(auto.layer4[0].auto, true);
  assert.equal(auto.layer4[0].flow?.background, "We propose X.");
  assert.equal(auto.layer4[0].flow?.conclusion, "It works.");
});

import { POST as chat } from "@/app/api/chat/route";
import { set } from "@/lib/cache";
import { keyFor } from "@/lib/cards";
test("chat answers any question, streams it and keeps sessions per browser", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.DIFFIN_CHATS = await mkdtemp(tmpdir() + "/chats-");
  delete process.env.SUPABASE_URL;
  process.env.LLM_API_KEY = "test";
  const q = { concept: "A", purpose: "flow" as const };
  await set(keyFor(q), {
    ...q,
    evidences: [],
    layer1: { text: "headline", evidenceIds: [] },
    layer2: null,
    timeline: [],
    layer4: [],
  });
  const sent: { role: string; content: string }[][] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).messages);
      const sse =
        'data: {"choices":[{"delta":{"content":"오늘은 "}}]}\n\n' +
        'data: {"choices":[{"delta":{"content":"맑아요"}}]}\n\ndata: [DONE]\n\n';
      return new Response(sse);
    },
  );
  const owner = "11111111-2222-4333-8444-555555555555";
  const ask = (body: object) =>
    chat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        body: JSON.stringify({ owner, card: q, ...body }),
      }),
    );
  const { listSessions, getMessages, deleteSession, createSession } =
    await import("@/lib/chatStore");
  // Each search makes a session (the card page does it); the chat belongs to it.
  const id = await createSession(owner, "A · 비전", "A", { concept: "A" });
  assert.equal((await ask({ question: "x" })).status, 400);
  const r = await ask({ question: "weather?", sessionId: id });
  // Not limited to the card: the model's answer comes through as it streams.
  assert.equal(await r.text(), "오늘은 맑아요");
  assert.match(sent[0][0].content, /headline/);
  await (await ask({ question: "again", sessionId: id })).text();
  // The second question carries the stored history of the session.
  assert.deepEqual(
    sent[1].slice(1).map((m) => m.content),
    ["weather?", "오늘은 맑아요", "again"],
  );
  assert.equal((await listSessions(owner))[0].query?.concept, "A");
  assert.equal((await getMessages(owner, id))!.length, 4);
  // Another browser cannot read or delete it.
  assert.equal(
    await getMessages("99999999-2222-4333-8444-555555555555", id),
    null,
  );
  assert.equal(await deleteSession(owner, id), true);
  assert.equal((await listSessions(owner)).length, 0);
});

test("sessions: a lost session is made again from the page's copy; a card is kept", async (t) => {
  process.env.DIFFIN_CHATS = await mkdtemp(tmpdir() + "/chats-");
  delete process.env.DATABASE_URL;
  process.env.LLM_API_KEY = "test";
  const sent: { content: string }[][] = [];
  t.mock.method(globalThis, "fetch", async (_u: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).messages);
    return new Response(
      'data: {"choices":[{"delta":{"content":"네"}}]}\n\ndata: [DONE]\n\n',
    );
  });
  const owner = "11111111-2222-4333-8444-666666666666";
  const id = "22222222-2222-4333-8444-666666666666";
  const r = await chat(
    new Request("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        owner,
        sessionId: id,
        question: "다시",
        title: "Transformer · 비전",
        history: [
          { role: "user", content: "처음" },
          { role: "assistant", content: "답" },
        ],
      }),
    }),
  );
  assert.equal(await r.text(), "네");
  assert.deepEqual(
    sent[0].slice(1).map((m) => m.content),
    ["처음", "답", "다시"],
  );
  const store = await import("@/lib/chatStore");
  assert.equal(
    (await store.getSession(owner, id))?.title,
    "Transformer · 비전",
  );
  await store.saveCard(owner, id, { concept: "Transformer" });
  assert.deepEqual(await store.getCard(owner, id), { concept: "Transformer" });
  // The list stays light: cards are not in it.
  assert.ok(!("card" in (await store.listSessions(owner))[0]));
});
