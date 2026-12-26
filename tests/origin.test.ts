import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { findOrigin } from "@/lib/steps/origin";
import { classifyScope } from "@/lib/steps/scope";
import { buildChain } from "@/lib/chain";
import type { Paper, Citation, Scope } from "@/types";
import type { Vector } from "@/lib/semanticScholar";

const llm = (data: unknown) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
const raw = (
  paperId: string,
  title: string,
  year: number,
  citationCount: number,
) => ({
  paperId,
  title,
  year,
  citationCount,
  abstract: title + " abstract",
});

test("origin: the paper the top results share wins over a keyword-heavy title", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.S2_API_KEY = "unit";
  process.env.LLM_API_KEY = "test";
  delete process.env.TYPESAFE_API_KEY;
  let candidates: {
    key: string;
    title: string;
    cited_by_top_results: number;
  }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("openai.com")) {
      const user = JSON.parse(
        JSON.parse(String(init.body)).messages[1].content,
      );
      candidates = user.candidates;
      const aiayn = candidates.find(
        (c) => c.title === "Attention Is All You Need",
      )!;
      return llm({ pick: aiayn.key, reason: "introduced self-attention only" });
    }
    const q = decodeURIComponent(url);
    if (q.includes("/search?"))
      return Response.json({
        data: [
          raw("swin", "Swin Transformer", 2021, 20000),
          raw("vit", "An Image is Worth 16x16 Words", 2020, 40000),
          raw("bert", "BERT", 2018, 90000),
        ],
      });
    if (q.includes("/references"))
      return Response.json({
        data: [
          { citedPaper: { paperId: "aiayn" } },
          { citedPaper: { paperId: "adam" } },
        ],
      });
    if (q.includes("paper/batch"))
      return Response.json([
        raw("aiayn", "Attention Is All You Need", 2017, 100000),
        raw("adam", "Adam: A Method for Stochastic Optimization", 2014, 150000),
      ]);
    return Response.json({ data: [] });
  });
  const o = await findOrigin("Transformer", undefined, {
    englishTerm: "transformer",
    queries: ["transformer"],
    seedCandidates: [],
  });
  assert.equal(o?.seed.id, "aiayn");
  assert.equal(o?.seedSource, "llm");
  // Shared ancestors are offered with how many top results cite them.
  assert.equal(
    candidates.find((c) => c.title === "Attention Is All You Need")!
      .cited_by_top_results,
    3,
  );
});

test("scope without JEV: the LLM classifies in batches with short aliases", async (t) => {
  process.env.LLM_API_KEY = "test";
  t.mock.method(globalThis, "fetch", async () =>
    llm({
      items: [
        { id: "P1", uses_mechanism: true, scope: "core", domain: "general" },
        {
          id: "P2",
          uses_mechanism: true,
          scope: "domain_transfer",
          domain: "vision",
        },
      ],
    }),
  );
  const p = (id: string): Paper => ({
    id,
    title: id,
    year: 2020,
    abstract: "a",
    citationCount: 1,
    venue: "",
    url: "",
    source: "s2",
  });
  const rows: Citation[] = ["linformer", "vit"].map((id) => ({
    paper: p(id),
    contexts: [],
    intents: [],
    isInfluential: false,
  }));
  const out = await classifyScope(
    "self-attention만으로 시퀀스를 처리",
    p("o"),
    rows,
    new Map(),
  );
  assert.equal(out.get("linformer")!.scope.core, 1);
  assert.equal(out.get("vit")!.domain, "vision");
  assert.equal(out.get("vit")!.source, "llm");
});

test("balance: applications drop out, one transfer to another field, core papers first", async () => {
  const now = 2026;
  const seed: Paper = {
    id: "seed",
    title: "seed",
    year: 2017,
    abstract: "",
    citationCount: 1,
    venue: "",
    url: "",
    source: "s2",
  };
  const p = (id: string, year: number): Citation => ({
    paper: { ...seed, id, title: id, year, citationCount: 500 },
    contexts: [],
    intents: [],
    isInfluential: false,
    proposedBy: "similar",
  });
  const pool = [
    p("vit", 2020),
    p("swin", 2021),
    p("deit", 2021),
    p("medical", 2022),
    p("xl", 2019),
    p("linformer", 2020),
    p("flash", 2022),
    p("new", 2025),
  ];
  const sc = (
    kind: "core" | "domain_transfer" | "application",
    domain: Scope["domain"],
  ): Scope => ({
    usesMechanism: 1,
    scope: {
      core: kind === "core" ? 1 : 0,
      domain_transfer: kind === "domain_transfer" ? 1 : 0,
      application: kind === "application" ? 1 : 0,
    },
    domain,
    source: "llm",
  });
  const scopes = new Map<string, Scope>([
    ["vit", sc("domain_transfer", "vision")],
    ["swin", sc("domain_transfer", "vision")],
    ["deit", sc("domain_transfer", "vision")],
    ["medical", sc("application", "vision")],
    ["xl", sc("core", "nlp")],
    ["linformer", sc("core", "general")],
    ["flash", sc("core", "general")],
    ["new", sc("core", "general")],
  ]);
  // Vision papers look most similar to the origin here, to show the balance rules win.
  // Each paper gets its own direction, so no two are near copies of each other.
  const sim: Record<string, number> = {
    vit: 0.95,
    swin: 0.94,
    deit: 0.93,
    medical: 0.92,
    xl: 0.85,
    linformer: 0.84,
    flash: 0.83,
    new: 0.82,
  };
  const ids0 = Object.keys(sim);
  const vecs = new Map<string, Vector>([
    ["seed", { vector: [1, ...ids0.map(() => 0)] }],
  ]);
  ids0.forEach((id, i) => {
    const v = [sim[id], ...ids0.map(() => 0)];
    v[i + 1] = Math.sqrt(1 - sim[id] ** 2);
    vecs.set(id, { vector: v });
  });
  const steps = await buildChain(
    seed,
    pool,
    "flow",
    vecs,
    undefined,
    now,
    undefined,
    scopes,
  );
  const ids = steps.map((s) => s.id);
  assert.ok(!ids.includes("medical"));
  // At most one transfer to another field (vision), however similar those papers look.
  assert.ok(
    ids.filter((id) => ["vit", "swin", "deit"].includes(id)).length <= 1,
  );
  assert.equal(ids.length, 4);
  assert.ok(ids.filter((id) => scopes.get(id)!.scope.core).length >= 3);
});
