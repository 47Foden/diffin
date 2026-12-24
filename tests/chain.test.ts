import test from "node:test";
import assert from "node:assert/strict";
import { bucketsFor, buildChain } from "@/lib/chain";
import type { Paper, Citation } from "@/types";
import type { Vector } from "@/lib/semanticScholar";

const now = 2026;
const paper = (
  id: string,
  year: number,
  citationCount = 100,
  refs: string[] = [],
): Paper => ({
  id,
  title: id,
  year,
  abstract: "",
  citationCount,
  venue: "",
  url: "",
  source: "s2",
  refs,
});
const cite = (p: Paper, extra: Partial<Citation> = {}): Citation => ({
  paper: p,
  contexts: [],
  intents: [],
  isInfluential: false,
  proposedBy: "similar",
  ...extra,
});
const unit = (deg: number): Vector => ({
  vector: [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)],
});

test("buckets: old origin, middle steps within nine years, the last two years as frontier", () => {
  const flow = bucketsFor(2014, now, "flow");
  assert.equal(flow.at(-1)!.frontier, true);
  assert.deepEqual([flow.at(-1)!.from, flow.at(-1)!.to], [2025, 2026]);
  assert.equal(flow[0].from, 2017);
  assert.equal(
    flow.reduce((a, b) => a + b.slots, 0),
    4,
  );
  const latest = bucketsFor(2014, now, "latest");
  assert.equal(latest.at(-1)!.slots, 2);
  assert.equal(latest[0].from, 2021);
  // A recent origin still yields four steps.
  assert.equal(
    bucketsFor(2023, now, "flow").reduce((a, b) => a + b.slots, 0),
    4,
  );
});

test("the chain reaches the frontier, skips near copies and follows citations", async () => {
  const seed = paper("seed", 2017);
  const vecs = new Map<string, Vector>([
    ["seed", unit(0)],
    ["copyA", unit(10)],
    ["copyB", unit(10.5)], // near copy of copyA
    ["mid", unit(25)],
    ["late", unit(40)],
    ["new", unit(52)],
    ["off", unit(80)], // another topic
    ["old", unit(15)],
  ]);
  const pool = [
    cite(paper("copyA", 2018, 900, ["seed"]), { cites: true }),
    cite(paper("copyB", 2018, 950, ["seed"]), { cites: true }),
    cite(paper("old", 2016, 5000)),
    cite(paper("mid", 2021, 300)),
    cite(paper("off", 2022, 9000)),
    cite(paper("new", 2025, 40)),
  ];
  // "late" only appears as a paper citing "mid" (forward chaining).
  const expand = async (id: string) =>
    id === "mid"
      ? [cite(paper("late", 2023, 120, ["mid"]), { proposedBy: "graph" })]
      : [];
  const steps = await buildChain(seed, pool, "flow", vecs, expand, now);
  const ids = steps.map((s) => s.id);
  assert.ok(!(ids.includes("copyA") && ids.includes("copyB")));
  assert.ok(!ids.includes("off"));
  assert.ok(ids.includes("late"));
  assert.equal(steps.at(-1)!.id, "new");
  assert.equal(steps.at(-1)!.frontier, true);
  // The expanded paper joined the pool, with its link to "mid".
  assert.deepEqual(pool.find((c) => c.paper.id === "late")!.paper.refs, [
    "mid",
  ]);
});

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { GET as branches } from "@/app/api/branches/route";
test("branches: research lines of a keyword, each with an origin found on S2", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.S2_API_KEY = "unit";
  process.env.LLM_API_KEY = "test";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.includes("openai.com"))
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                branches: [
                  {
                    label: "Transformer Self-Attention",
                    description: "a",
                    seedTitle: "Attention Is All You Need",
                    year: 2017,
                  },
                  {
                    label: "CNN Channel Attention",
                    description: "b",
                    seedTitle: "Squeeze-and-Excitation Networks",
                    year: 2018,
                  },
                  {
                    label: "Invented",
                    description: "c",
                    seedTitle: "A Paper Nobody Wrote",
                    year: 2020,
                  },
                ],
              }),
            },
          },
        ],
      });
    const q = decodeURIComponent(url);
    const hit = [
      "Attention Is All You Need",
      "Squeeze-and-Excitation Networks",
    ].find((x) => q.includes("query=" + x));
    return Response.json({
      data: hit
        ? [
            {
              paperId: hit.slice(0, 3),
              title: hit,
              year: 2017,
              citationCount: 9,
            },
          ]
        : [],
    });
  });
  const res = await branches(
    new Request("http://localhost/api/branches?concept=Attention"),
  );
  const body = await res.json();
  assert.deepEqual(
    body.branches.map((b: { label: string }) => b.label),
    ["Transformer Self-Attention", "CNN Channel Attention"],
  );
  assert.equal(body.branches[0].seed.id, "Att");
});
