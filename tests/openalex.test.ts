import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { lineage } from "@/lib/lineage";
import { restoreAbstract } from "@/lib/openalex";
import { classifyRelations } from "@/lib/steps/relations";
import { writeCard, numberInText } from "@/lib/steps/card";
import { normalize } from "@/lib/openreview";
import type { Paper, TimelineNode } from "@/types";

const llm = (data: unknown) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
const words = (text: string) =>
  Object.fromEntries(
    [...new Set(text.split(" "))].map((w) => [
      w,
      text.split(" ").flatMap((x, i) => (x === w ? [i] : [])),
    ]),
  );
const BN =
  "Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift";
const works = [
  {
    id: "https://openalex.org/W1",
    title: BN,
    publication_year: 2015,
    cited_by_count: 50000,
    abstract_inverted_index: words(
      "We normalize layer inputs over a mini-batch.",
    ),
    referenced_works: [],
  },
  {
    id: "https://openalex.org/W2",
    title:
      "Understanding the Disharmony between Dropout and Batch Normalization by Variance Shift",
    publication_year: 2018,
    cited_by_count: 300,
    abstract_inverted_index: words("Dropout and batch normalization conflict."),
    referenced_works: ["https://openalex.org/W1"],
  },
  {
    id: "https://openalex.org/W3",
    title: "Layer Normalization",
    publication_year: 2016,
    cited_by_count: 9000,
    abstract_inverted_index: words(
      "Batch normalization depends on the mini-batch. We compute statistics over the layer instead.",
    ),
    referenced_works: ["https://openalex.org/W1"],
    primary_location: {
      source: { display_name: "arXiv (Cornell University)" },
    },
  },
];

test("restores OpenAlex abstracts in word order", () => {
  assert.equal(restoreAbstract(words("a b a c")), "a b a c");
});

test("without an S2 key, BatchNorm resolves the 2015 origin via OpenAlex and drops invented titles", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  delete process.env.S2_API_KEY;
  process.env.LLM_API_KEY = "test";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("openai.com")) {
      const system = JSON.parse(String(init.body)).messages[0].content;
      if (system.includes("발전 경로 후보"))
        return llm({
          seed: { title: BN, year: 2015 },
          successors: [
            { title: "Layer Normalization", year: 2016, hypothesis: "축 변경" },
            {
              title: "A Paper That Does Not Exist",
              year: 2020,
              hypothesis: "",
            },
          ],
        });
      return llm({
        englishTerm: "batch normalization",
        queries: ["batch normalization"],
        seedCandidates: [],
      });
    }
    if (url.includes("semanticscholar"))
      return new Response("", { status: 429 });
    if (url.includes("api.openalex.org")) {
      const q = new URL(url).searchParams;
      const filter = q.get("filter") || "";
      if (filter.startsWith("title.search:")) {
        const title = filter.slice(13);
        return Response.json({
          results: works.filter((w) =>
            normalize(w.title).includes(normalize(title).slice(0, 20)),
          ),
        });
      }
      if (filter === "cites:W1")
        return Response.json({ results: [works[1], works[2]] });
      // Keyword search ranks a keyword-similar paper first; it must not become the seed.
      return Response.json({ results: [works[1]] });
    }
    return Response.json({ notes: [], results: [] });
  });
  const result = await lineage("BatchNorm");
  assert.equal(result?.provider, "openalex");
  assert.equal(result?.seed.title, BN);
  assert.equal(result?.seedSource, "llm-verified");
  const titles = result!.followups.map((c) => c.paper.title);
  assert.ok(titles.includes("Layer Normalization"));
  assert.ok(!titles.includes("A Paper That Does Not Exist"));
  const ln = result!.followups.find(
    (c) => c.paper.title === "Layer Normalization",
  )!;
  assert.equal(ln.cites, true);
  assert.equal(ln.proposedBy, "llm");
  // A preprint server is not a venue.
  assert.equal(ln.paper.venue, "");
});

const seed: Paper = {
  id: "s",
  title: "Batch Normalization",
  year: 2015,
  abstract: "",
  citationCount: 1,
  venue: "",
  url: "",
  source: "openalex",
};

test("an abstract that names the original method counts as medium evidence; uncited papers stay low", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.LLM_API_KEY = "test";
  const abstract =
    "Batch normalization depends on the mini-batch. We compute statistics over the layer instead.";
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const { batch } = JSON.parse(
      JSON.parse(String(init.body)).messages[1].content,
    );
    return llm({
      items: batch.map((p: { id: string }) => ({
        paperId: p.id,
        relation: "대체",
        changed: "배치 대신 층 단위 통계",
        reason: "작은 배치에서 불안정",
        evidence: ["Batch normalization depends on the mini-batch."],
        evidenceSource: "citation",
        confidence: "high",
      })),
    });
  });
  const paper = (id: string): Paper => ({
    ...seed,
    id,
    title: id,
    year: 2016,
    abstract,
  });
  const rows = await classifyRelations(seed, [
    {
      paper: paper("a"),
      contexts: [],
      intents: [],
      isInfluential: false,
      cites: true,
    },
    {
      paper: paper("b"),
      contexts: [],
      intents: [],
      isInfluential: false,
      cites: false,
    },
  ]);
  assert.equal(rows[0].relation, "대체");
  assert.equal(rows[0].evidenceSource, "abstract");
  assert.equal(rows[0].confidence, "medium");
  assert.equal(rows[1].confidence, "low");
});

test("numbers must appear in the cited evidence", () => {
  assert.ok(numberInText(76.3, "top-1 accuracy of 76.3% on ImageNet"));
  assert.ok(numberInText(1200, "trained on 1,200 images"));
  assert.ok(!numberInText(7, "published in 2017"));
  assert.ok(!numberInText(80.1, "accuracy improves to 79.9"));
});

test("a card keeps grounded papers, drops invented numbers and survives one ungrounded paper", async (t) => {
  process.env.LLM_API_KEY = "test";
  const timeline: TimelineNode[] = ["p1", "p2"].map((paperId, i) => ({
    paperId,
    role: i ? "전환점" : "원조",
    year: 2015 + i,
    title: paperId,
    changed: "",
    signals: {
      relation: true,
      verified: false,
      adopted: false,
      suitable: false,
    },
  }));
  const evidences = [
    {
      id: "E1",
      type: "paper" as const,
      paperId: "p1",
      text: "We reach 76.3% top-1 on ImageNet with ResNet-50.",
      url: "",
    },
    {
      id: "E2",
      type: "paper" as const,
      paperId: "p2",
      text: "layer statistics",
      url: "",
    },
  ];
  const digest = (paperId: string, evidenceIds: string[]) => ({
    paperId,
    role: paperId === "p1" ? "원조" : "전환점",
    tldrEn: Array(30).fill("word").join(" "),
    oneLineKo: "바뀐 점",
    beforeAfter: {
      before: "배치 통계",
      after: "층 통계 사용",
      changedPart: "층 통계",
    },
    keyNumbers: [
      {
        metric: "Top-1",
        baseline: null,
        value: 76.3,
        unit: "%",
        higherIsBetter: true,
        evidenceId: "E1",
      },
      {
        metric: "Top-5",
        baseline: null,
        value: 93.2,
        unit: "%",
        higherIsBetter: true,
        evidenceId: "E1",
      },
    ],
    setup: {
      datasets: ["ImageNet", "CIFAR-10"],
      models: ["ResNet-50"],
      comparedWith: [],
    },
    limitations: ["작은 배치에서 불안정"],
    limitationSource: "review",
    evidenceIds,
  });
  t.mock.method(globalThis, "fetch", async () =>
    llm({
      layer1: { text: "배치에서 층으로 바뀌었다", evidenceIds: ["E1"] },
      layer2: null,
      layer4: [digest("p1", ["E1"]), digest("p2", ["E9"])],
    }),
  );
  const card = await writeCard("BatchNorm", timeline, evidences);
  assert.ok(card);
  assert.equal(card.layer2, null);
  assert.equal(card.layer4.length, 1);
  const row = card.layer4[0];
  assert.deepEqual(
    row.keyNumbers?.map((k) => k.value),
    [76.3],
  );
  assert.deepEqual(row.setup?.datasets, ["ImageNet"]);
  assert.equal(row.tldrEn!.split(" ").length, 25);
  // "review" needs a review in the evidence.
  assert.equal(row.limitationSource, "author");
});

test("with an S2 key, verified LLM successors are added with their citation sentences", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.S2_API_KEY = "unit";
  process.env.LLM_API_KEY = "test";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("openai.com")) {
      const system = JSON.parse(String(init.body)).messages[0].content;
      return system.includes("발전 경로 후보")
        ? llm({
            seed: { title: BN, year: 2015 },
            successors: [
              {
                title: "Layer Normalization",
                year: 2016,
                hypothesis: "축 변경",
              },
            ],
          })
        : llm({
            englishTerm: "batch normalization",
            queries: ["batch normalization"],
            seedCandidates: [{ title: BN, year: 2015 }],
          });
    }
    const q = decodeURIComponent(url);
    if (q.includes("/search?query=" + BN))
      return Response.json({
        data: [{ paperId: "bn", title: BN, year: 2015, citationCount: 50000 }],
      });
    if (q.includes("/search?query=Layer Normalization"))
      return Response.json({
        data: [
          {
            paperId: "ln",
            title: "Layer Normalization",
            year: 2016,
            citationCount: 9000,
          },
        ],
      });
    if (q.includes("bn/citations")) return Response.json({ data: [] });
    if (q.includes("ln/references"))
      return Response.json({
        data: [
          { citedPaper: { paperId: "x" } },
          {
            citedPaper: { paperId: "bn" },
            contexts: [
              "Unlike batch normalization, we normalize over the layer.",
            ],
            intents: ["methodology"],
            isInfluential: true,
          },
        ],
      });
    return Response.json({ data: [], results: [], notes: [] });
  });
  const result = await lineage("BatchNorm");
  assert.equal(result?.provider, "s2");
  const ln = result!.followups[0];
  assert.equal(ln.paper.title, "Layer Normalization");
  assert.equal(ln.cites, true);
  assert.equal(ln.contexts.length, 1);
  assert.equal(ln.hypothesis, "축 변경");
});

import { buildTimeline } from "@/lib/select";
test("the timeline aims for five papers and marks weaker fills", () => {
  const year = new Date().getFullYear();
  const cs = [9, 7, 5, 3, 1, 0].map((age, i) => ({
    paper: { ...seed, id: "p" + i, title: "p" + i, year: year - age },
    contexts: [],
    intents: [],
    isInfluential: false,
    proposedBy: "llm" as const,
    hypothesis: "변화 " + i,
  }));
  const rs = cs.map((c, i) => ({
    paperId: c.paper.id,
    relation: i === 0 ? ("대체" as const) : ("단순 언급" as const),
    changed: i === 0 ? "축 변경" : "",
    reason: "",
    evidence: [],
    confidence: "medium" as const,
  }));
  const nodes = buildTimeline(
    { ...seed, year: year - 11 },
    cs,
    rs,
    null,
    [],
    {},
    {},
    "flow",
  );
  assert.equal(nodes.length, 5);
  assert.equal(nodes.filter((n) => n.relaxed).length, 3);
  assert.ok(
    nodes.some((n) => n.changed === "변화 1" || n.changed === "변화 2"),
  );
});

test("when S2 and OpenAlex both fail, the LLM lineage found on arXiv still gives a timeline", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.S2_API_KEY = "unit";
  process.env.LLM_API_KEY = "test";
  const KD = "Distilling the Knowledge in a Neural Network";
  const entries: Record<string, [string, string]> = {
    [KD]: ["1503.02531", "2015"],
    "FitNets: Hints for Thin Deep Nets": ["1412.6550", "2014"],
    "DistilBERT, a distilled version of BERT": ["1910.01108", "2019"],
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("openai.com")) {
      const system = JSON.parse(String(init.body)).messages[0].content;
      return system.includes("발전 경로 후보")
        ? llm({
            seed: { title: KD, year: 2015 },
            successors: [
              {
                title: "FitNets: Hints for Thin Deep Nets",
                year: 2014,
                hypothesis: "중간 표현 전달",
              },
              {
                title: "DistilBERT, a distilled version of BERT",
                year: 2019,
                hypothesis: "언어모델 증류",
              },
            ],
          })
        : llm({
            englishTerm: "knowledge distillation",
            queries: ["knowledge distillation"],
            seedCandidates: [],
          });
    }
    if (url.includes("semanticscholar"))
      return new Response("", { status: 403 });
    if (url.includes("openalex")) return new Response("", { status: 401 });
    if (url.includes("crossref"))
      return Response.json({ message: { items: [] } });
    if (url.includes("export.arxiv.org")) {
      const q = new URL(url).searchParams.get("search_query") || "";
      const hit = Object.entries(entries).find(([title]) => q.includes(title));
      return new Response(
        "<feed>" +
          (hit
            ? "<entry><id>https://arxiv.org/abs/" +
              hit[1][0] +
              "v1</id><title>" +
              hit[0] +
              "</title><summary>abstract</summary><published>" +
              hit[1][1] +
              "-01</published></entry>"
            : "") +
          "</feed>",
      );
    }
    return new Response("", { status: 404 });
  });
  const result = await lineage("Knowledge Distillation");
  assert.equal(result?.seed.title, KD);
  // FitNets' preprint (2014) is a year before the 2015 seed and still counts.
  const titles = result!.followups.map((c) => c.paper.title);
  assert.ok(titles.includes("FitNets: Hints for Thin Deep Nets"));
  assert.ok(titles.includes("DistilBERT, a distilled version of BERT"));
  assert.ok(result!.followups.every((c) => c.proposedBy === "llm"));
});
