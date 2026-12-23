import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { PDFDocument } from "pdf-lib";
import { parseLecture, lecturePages } from "@/lib/lecture";
test("PDF ignores title slide, groups pages and bypasses L1 on hash hit", async (t) => {
  process.env.DIFFIN_CACHE = await mkdtemp(tmpdir() + "/diffin-");
  process.env.LLM_API_KEY = "test";
  const pdf = await PDFDocument.create();
  pdf.addPage();
  for (let i = 0; i < 2; i++)
    pdf
      .addPage()
      .drawText(
        "Attention uses queries and keys to compute weights for values.",
      );
  const bytes = await pdf.save();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              items: [1, 2, 3].map((page) => ({
                page,
                concept: "어텐션",
                englishTerm: "Attention",
                summary: "가중치 계산",
              })),
            }),
          },
        },
      ],
    });
  });
  const result = await parseLecture(bytes.slice());
  assert.deepEqual(result.concepts[0].pages, [2, 3]);
  assert.equal((await lecturePages(result.lectureId, "Attention")).length, 2);
  await parseLecture(bytes.slice());
  assert.equal(calls, 1);
});
