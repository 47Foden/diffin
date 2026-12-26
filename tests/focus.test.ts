import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { focusByRules, readFocus } from "@/lib/steps/focus";
import { buildChain } from "@/lib/chain";
import { pickRelated, RELATED_MAX } from "@/lib/steps/related";
import type { Paper, Citation, Scope, Focus, RelatedPaper } from "@/types";
import type { Vector } from "@/lib/semanticScholar";

test("direction by rules: Korean words give the field and a search query", () => {
  const f = focusByRules(
    "transformer",
    "Transformer에서 시각 처리에 관한 모델 발전 소개",
  );
  assert.equal(f?.domain, "vision");
  assert.deepEqual(f?.queries, ["vision transformer"]);
  assert.equal(
    focusByRules("transformer", "이미지와 텍스트를 같이")?.domain,
    "multimodal",
  );
  assert.equal(focusByRules("bert", "경량화 쪽")?.aspect, "효율·경량화");
  assert.equal(focusByRules("x", "그냥 궁금함"), null);
});

test("direction by the LLM; a chosen research line is not a direction", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.LLM_API_KEY = "test";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              domain: "vision",
              aspect: "이미지 인식 모델로의 확장",
              queries: [
                "vision transformer",
                "hierarchical vision transformer",
              ],
            }),
          },
        },
      ],
    }),
  );
  const f = await readFocus(
    "Transformer",
    "transformer",
    "시각 처리 모델 발전",
  );
  assert.equal(f?.domain, "vision");
  assert.equal(f?.queries.length, 2);
  assert.equal(
    await readFocus(
      "Attention",
      "attention",
      "Transformer Self-Attention · 원조 논문: Attention Is All You Need",
    ),
    null,
  );
});

const vision: Focus = {
  text: "시각 처리 모델 발전",
  domain: "vision",
  aspect: "비전 모델로의 확장",
  queries: ["vision transformer"],
  source: "llm",
};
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
const cite = (id: string, year: number): Citation => ({
  paper: { ...seed, id, title: id, year, citationCount: 500 },
  contexts: [],
  intents: [],
  isInfluential: false,
  proposedBy: "similar",
});
const sc = (
  kind: "core" | "domain_transfer" | "application",
  domain: Scope["domain"],
  fitsFocus?: number,
): Scope => ({
  usesMechanism: 1,
  scope: {
    core: kind === "core" ? 1 : 0,
    domain_transfer: kind === "domain_transfer" ? 1 : 0,
    application: kind === "application" ? 1 : 0,
  },
  domain,
  source: "llm",
  ...(fitsFocus !== undefined ? { fitsFocus } : {}),
});

test("with a vision direction, vision steps fill the timeline and NLP steps drop out", async () => {
  const pool = [
    cite("bert", 2018),
    cite("vit", 2020),
    cite("xl", 2019),
    cite("swin", 2021),
    cite("gpt3", 2020),
    cite("mae", 2022),
    cite("llama", 2023),
    cite("dinov2", 2023),
    cite("sam2", 2025),
    cite("llm25", 2025),
  ];
  const scopes = new Map<string, Scope>([
    ["bert", sc("core", "nlp", 0)],
    ["xl", sc("core", "nlp", 0)],
    ["gpt3", sc("core", "nlp", 0)],
    ["llama", sc("core", "nlp", 0)],
    ["llm25", sc("core", "nlp", 0)],
    ["vit", sc("domain_transfer", "vision", 1)],
    ["swin", sc("domain_transfer", "vision", 1)],
    ["mae", sc("core", "vision", 1)],
    ["dinov2", sc("domain_transfer", "vision", 1)],
    ["sam2", sc("core", "vision", 1)],
  ]);
  // NLP papers look closer to the origin, to show the direction wins.
  const sim: Record<string, number> = {
    bert: 0.95,
    xl: 0.94,
    gpt3: 0.93,
    llama: 0.92,
    llm25: 0.91,
    vit: 0.8,
    swin: 0.79,
    mae: 0.78,
    dinov2: 0.77,
    sam2: 0.76,
  };
  const ids = Object.keys(sim);
  const vecs = new Map<string, Vector>([
    ["seed", { vector: [1, ...ids.map(() => 0)] }],
  ]);
  ids.forEach((id, i) => {
    const v = [sim[id], ...ids.map(() => 0)];
    v[i + 1] = Math.sqrt(1 - sim[id] ** 2);
    vecs.set(id, { vector: v });
  });
  const steps = await buildChain(
    seed,
    pool,
    "flow",
    vecs,
    undefined,
    2026,
    undefined,
    scopes,
    vision,
  );
  const chosen = steps.map((s) => s.id);
  assert.equal(chosen.length, 4);
  assert.ok(
    chosen.every((id) => scopes.get(id)!.domain === "vision"),
    chosen.join(),
  );
  // More than one transfer into the asked field is fine.
  assert.ok(
    chosen.filter((id) => ["vit", "swin", "dinov2"].includes(id)).length >= 2,
  );
  // Without the direction the same pool stays in NLP, with at most one transfer.
  const plain = (
    await buildChain(
      seed,
      pool.map((c) => ({ ...c })),
      "flow",
      vecs,
      undefined,
      2026,
      undefined,
      scopes,
    )
  ).map((s) => s.id);
  assert.ok(
    plain.filter((id) => ["vit", "swin", "dinov2"].includes(id)).length <= 1,
  );
});

test("related papers: at most four, each with its reasons; applications drop out", () => {
  const rel = (id: string, year: number, citationCount = 50): RelatedPaper => ({
    ...seed,
    id,
    title: id,
    year,
    citationCount,
    abstract: "a",
  });
  const papers = ["a", "b", "c", "d", "e", "app"].map((id, i) =>
    rel(id, 2019 + i, id === "a" ? 5000 : 50),
  );
  const followups: Citation[] = papers.map((p) => ({
    paper: { ...p, refs: p.id === "b" ? ["vit"] : [] },
    contexts: [],
    intents: [],
    isInfluential: false,
  }));
  const scopes: Record<string, Scope> = {
    a: sc("core", "general"),
    b: sc("core", "vision", 1),
    app: sc("application", "vision", 1),
    e: sc("core", "nlp", 0),
  };
  const out = pickRelated(
    papers,
    followups,
    [
      { paperId: "seed", year: 2017, role: "원조", title: "seed" },
      { paperId: "vit", year: 2020, role: "전환점", title: "vit" },
    ],
    scopes,
    vision,
    2026,
  );
  assert.ok(out.length <= RELATED_MAX);
  assert.equal(out[0].id, "b");
  assert.ok(out[0].reasons!.includes("2020 전환점 논문을 인용"));
  assert.ok(out[0].reasons!.includes("알고 싶은 방향과 일치"));
  assert.ok(!out.some((p) => p.id === "app" || p.id === "e"));
});
