import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { judgeCandidate, band } from "@/lib/steps/judge";
import { buildChain, jevScore } from "@/lib/chain";
import type { Paper, Citation, Verdict } from "@/types";
import type { Vector } from "@/lib/semanticScholar";

const paper = (id: string, year: number): Paper => ({
  id,
  title: id,
  year,
  abstract: "We improve attention.",
  citationCount: 100,
  venue: "",
  url: "",
  source: "s2",
});
const probs = (replaces: number, extends_: number) => ({
  replaces,
  extends: extends_,
  applies: 0,
  compares: 0,
  mentions: 1 - replaces - extends_,
});

test("JEV request: endpoint, key, model, typed questions; answers become a verdict", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.TYPESAFE_API_KEY = "ts-unit";
  delete process.env.JEV_MODEL;
  let sent:
    | {
        url: string;
        auth: string | null;
        body: { model: string; questions: Record<string, { type: string }> };
      }
    | undefined;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    sent = {
      url,
      auth: new Headers(init.headers).get("authorization"),
      body: JSON.parse(String(init.body)),
    };
    return Response.json({
      model: "jev-1.13.0",
      answers: {
        same_line: { type: "noul", noul: 0.92 },
        paper_type: {
          type: "choice",
          choice: "method",
          confidence: 0.9,
          probabilities: { method: 0.9, survey: 0.05, benchmark: 0.05 },
        },
        relation: {
          type: "choice",
          choice: "replaces",
          confidence: 0.7,
          probabilities: probs(0.7, 0.2),
        },
        solves_limit: { type: "noul", noul: 0.8 },
        change_size: {
          type: "score",
          score: 2,
          confidence: 0.6,
          probabilities: {},
        },
        evidence: {
          type: "score",
          score: 3,
          confidence: 0.8,
          probabilities: {},
        },
        undergrad_fit: {
          type: "score",
          score: 1.5,
          confidence: 0.5,
          probabilities: {},
        },
      },
    });
  });
  const v = await judgeCandidate("Attention", paper("o", 2017), {
    paper: paper("c", 2022),
    contexts: ["Unlike standard attention, ..."],
    intents: [],
    isInfluential: false,
  });
  assert.equal(sent!.url, "https://api.typesafe.ai/v1/systemone");
  assert.equal(sent!.auth, "Bearer ts-unit");
  assert.equal(sent!.body.model, "jev-latest");
  assert.equal(sent!.body.questions.same_line.type, "noul");
  assert.equal(sent!.body.questions.relation.type, "choice");
  assert.equal(sent!.body.questions.change_size.type, "score");
  assert.ok(v);
  assert.equal(v.sameLine, 0.92);
  assert.equal(v.changeSize, 2 / 3);
  assert.equal(v.evidence, 1);
  assert.equal(v.band, "accept");
  delete process.env.TYPESAFE_API_KEY;
});

test("bands: confident → accept, unsure → review, off the line or a survey → reject", () => {
  const base = {
    sameLine: 0.9,
    paperType: { choice: "method", probabilities: { method: 0.9 } },
    relation: { choice: "extends" as const, probabilities: probs(0.3, 0.5) },
    solvesLimit: 0.5,
    changeSize: 0.5,
    evidence: 0.5,
    undergradFit: 0.5,
  };
  assert.equal(band(base), "accept");
  assert.equal(band({ ...base, sameLine: 0.6 }), "review");
  assert.equal(band({ ...base, sameLine: 0.3 }), "reject");
  assert.equal(
    band({
      ...base,
      paperType: { choice: "survey", probabilities: { survey: 0.8 } },
    }),
    "reject",
  );
});

test("the chain skips papers JEV rejects and prefers stronger verdicts", async () => {
  const seed = paper("seed", 2017);
  const unit = (deg: number): Vector => ({
    vector: [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)],
  });
  const vecs = new Map<string, Vector>([
    ["seed", unit(0)],
    ["off", unit(20)],
    ["weak", unit(25)],
    ["strong", unit(30)],
  ]);
  const cite = (p: Paper): Citation => ({
    paper: p,
    contexts: [],
    intents: [],
    isInfluential: false,
    proposedBy: "similar",
  });
  const pool = [
    cite(paper("off", 2021)),
    cite(paper("weak", 2021)),
    cite(paper("strong", 2021)),
  ];
  const verdict = (sameLine: number, b: Verdict["band"]): Verdict => ({
    sameLine,
    paperType: { choice: "method", probabilities: { method: 1 } },
    relation: { choice: "replaces", probabilities: probs(sameLine, 0) },
    solvesLimit: sameLine,
    changeSize: 0.5,
    evidence: 0.5,
    undergradFit: 0.5,
    band: b,
  });
  const verdicts = new Map([
    ["off", verdict(0.2, "reject")],
    ["weak", verdict(0.5, "review")],
    ["strong", verdict(0.95, "accept")],
  ]);
  assert.ok(jevScore(verdicts.get("strong")) > jevScore(verdicts.get("weak")));
  const steps = await buildChain(
    seed,
    pool,
    "flow",
    vecs,
    undefined,
    2026,
    verdicts,
  );
  const ids = steps.map((s) => s.id);
  assert.ok(!ids.includes("off"));
  assert.equal(ids[0], "strong");
});
