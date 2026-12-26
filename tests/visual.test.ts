import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { paperVisual } from "@/lib/steps/visual";

test("paper visual: read from the arXiv body; numbers not in the text are dropped", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.LLM_API_KEY = "test";
  let seen = "";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("arxiv.org/html"))
      return new Response(
        "<html><body><div class='ltx_page_main ltx_document'><p>" +
          "The Transformer uses multi-head attention. ".repeat(60) +
          "</p><table><tr><td>Transformer (big)</td><td>28.4</td></tr><tr><td>ConvS2S</td><td>26.3</td></tr></table>" +
          "<section class='ltx_bibliography'>Vaswani 2017 secret</section></div></body></html>",
      );
    seen = String(init.body);
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              architecture: {
                input: "토큰",
                blocks: [
                  { name: "Multi-Head Attention", role: "토큰 사이 관계 계산" },
                ],
                output: "번역 문장",
              },
              procedure: [
                { step: "학습", detail: "WMT14로 학습" },
                { step: "평가", detail: "BLEU 측정" },
              ],
              setup: {
                datasets: [{ name: "WMT14 EN-DE", task: "번역" }],
                baselines: ["ConvS2S"],
                metrics: ["BLEU"],
                training: ["8×P100"],
              },
              results: [
                {
                  title: "WMT14 영→독",
                  metric: "BLEU",
                  unit: "",
                  higherIsBetter: true,
                  rows: [
                    { method: "Transformer (big)", value: 28.4, ours: true },
                    { method: "ConvS2S", value: "26.3", ours: false },
                    { method: "Invented", value: 99.9, ours: false },
                  ],
                },
              ],
              ablation: null,
              takeaways: ["순환 없이도 번역 품질이 높음"],
            }),
          },
        },
      ],
    });
  });
  const v = await paperVisual("1706.03762");
  assert.equal(v?.source, "fulltext");
  assert.ok(!seen.includes("secret"), "references are cut");
  assert.deepEqual(
    v?.results?.[0].rows.map((r) => r.value),
    [28.4, 26.3],
  );
  assert.equal(v?.architecture?.blocks[0].name, "Multi-Head Attention");
  assert.equal(v?.setup?.datasets[0].name, "WMT14 EN-DE");
});

test("LLM: a model that refuses temperature is asked again without it; a bad key says so", async (t) => {
  process.env.LLM_API_KEY = "test";
  const { callJSON, callJSONOrThrow, llmReason } = await import("@/lib/llm");
  const { z } = await import("zod");
  const bodies: Record<string, unknown>[] = [];
  t.mock.method(globalThis, "fetch", async (_u: string, init: RequestInit) => {
    const b = JSON.parse(String(init.body));
    bodies.push(b);
    if ("temperature" in b)
      return Response.json(
        {
          error: {
            message: "Unsupported value: 'temperature' does not support 0",
          },
        },
        { status: 400 },
      );
    return Response.json({
      choices: [{ message: { content: '{"ok":true}' } }],
    });
  });
  assert.deepEqual(await callJSON("s", "u", z.object({ ok: z.boolean() })), {
    ok: true,
  });
  assert.equal(bodies.length, 2);
  t.mock.restoreAll();
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      { error: { message: "Incorrect API key provided" } },
      { status: 401 },
    ),
  );
  await assert.rejects(callJSONOrThrow("s", "u", z.object({})), (e) =>
    /LLM 키가 거부/.test(llmReason(e)),
  );
});
