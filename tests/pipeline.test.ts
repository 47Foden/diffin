import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { POST } from "@/app/api/card/route";
import type { TimelineNode, Evidence } from "@/types";
for (const open of [false, true])
  test(
    (open ? "Open" : "S2") +
      " card route streams ordered stages, uses grounded IDs and reuses JSON cache",
    async (t) => {
      process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
      if (open) delete process.env.S2_API_KEY;
      else process.env.S2_API_KEY = "unit";
      process.env.LLM_API_KEY = "test";
      const paper = (i: number) => ({
        title: "Study of Algorithms " + i,
        abstract: "abstract " + i,
        paperId: "s" + i,
        year: 2015 + i,
        citationCount: 10 - i,
        venue: "ICML",
      });
      const reply = (data: unknown) =>
        Response.json({
          choices: [{ message: { content: JSON.stringify(data) } }],
        });
      const mock = t.mock.method(
        globalThis,
        "fetch",
        async (url: string, init: RequestInit) => {
          if (url.includes("openai.com")) {
            const q = JSON.parse(
              JSON.parse(String(init.body)).messages[1].content,
            );
            if (q.batch)
              return reply({
                items: q.batch.map((p: { id: string }) => ({
                  paperId: p.id,
                  relation: "확장",
                  changed: "범위 확대 " + p.id,
                  reason: "",
                  evidence: ["quoted change"],
                })),
              });
            if (q.timeline) {
              const evidenceIds = ["E1"];
              return reply({
                layer1: { text: "검증된 한 줄", evidenceIds },
                layer2: {
                  problem: "문제",
                  solution: "해결",
                  terms: [],
                  quiz: { question: "확인", answer: true, explain: "근거" },
                  evidenceIds,
                },
                layer4: q.timeline.map(({ paperId, role }: TimelineNode) => ({
                  paperId,
                  role,
                  summary: {
                    background: "배경",
                    setup: "조건",
                    baseline: "기준",
                    results: "결과",
                    limitations: "정보 없음",
                  },
                  limitationSource: null,
                  evidenceIds: [
                    q.evidences.find((e: Evidence) => e.paperId === paperId).id,
                  ],
                })),
              });
            }
            return reply({
              englishTerm: "study",
              queries: ["study"],
              seedCandidates: [{ title: "Study of Algorithms 0", year: 2015 }],
            });
          }
          if (open) {
            if (url.includes("semanticscholar"))
              throw Error("Unexpected S2 request");
            if (url.includes("crossref.org"))
              return Response.json({
                message: {
                  items: [0, 1, 2, 3].map((i) => ({
                    title: [paper(i).title],
                    DOI: "10.1/" + i,
                    published: { "date-parts": [[paper(i).year]] },
                    type: "proceedings-article",
                    "container-title": ["ICML"],
                  })),
                },
              });
            if (url.includes("export.arxiv.org"))
              return new Response(
                "<feed>" +
                  [0, 1, 2, 3]
                    .map(
                      (i) =>
                        "<entry><id>https://arxiv.org/abs/1901.1234" +
                        i +
                        "v1</id><title>" +
                        paper(i).title +
                        "</title><summary>abstract</summary><published>" +
                        paper(i).year +
                        "-01</published></entry>",
                    )
                    .join("") +
                  "</feed>",
              );
            if (url.includes("arxiv.org/html"))
              return new Response(
                '<p>We extend a method with a quoted change <a href="#b1">[1]</a>.</p><li class="ltx_bibitem" id="b1">Study of Algorithms 0</li>',
              );
          }
          if (url.includes("arxiv.org")) return new Response("<feed/>");
          if (url.includes("openreview.net"))
            return Response.json({ notes: [] });
          if (url.includes("/citations?"))
            return Response.json({
              data: [1, 2, 3].map((i) => ({
                citingPaper: paper(i),
                intents: ["methodology"],
                isInfluential: true,
                contexts: ["quoted change"],
              })),
            });
          return Response.json({ data: [paper(0)] });
        },
      );
      const req = (accept: string) =>
        new Request("http://localhost/api/card", {
          method: "POST",
          body: JSON.stringify({ concept: "study", purpose: "flow" }),
          headers: { accept },
        });
      const response = await POST(req("text/event-stream"));
      const events = (await response.text())
        .trim()
        .split("\n\n")
        .map((x) => JSON.parse(x.slice(6)));
      assert.deepEqual(
        events.slice(0, -1).map((e) => e.stage),
        [0, 1, 2, 3],
      );
      assert.equal(events.at(-1).data.timeline.length, 4);
      assert.equal(
        events.at(-1).data.discovery.provider,
        open ? "keyword" : "s2",
      );
      if (open)
        assert.equal(
          events
            .at(-1)
            .data.evidences.filter((e: Evidence) => e.type === "citation")
            .length,
          3,
        );
      const calls = mock.mock.calls.length;
      assert.deepEqual(
        await (await POST(req("application/json"))).json(),
        events.at(-1).data,
      );
      assert.equal(mock.mock.calls.length, calls);
    },
  );
