import { snapshot } from "@/lib/snapshots";
import { z } from "zod";
import { input, keyFor } from "@/lib/cards";
import { get } from "@/lib/cache";
import { callJSON } from "@/lib/llm";
import type { Card } from "@/types";
const schema = input.extend({
  question: z.string().trim().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(5000),
      }),
    )
    .default([]),
});
const answer = z.object({
  inScope: z.boolean(),
  sentences: z
    .array(
      z.object({
        text: z.string().max(500),
        evidenceIds: z.array(z.string()).min(1),
      }),
    )
    .max(6),
});
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return new Response("질문을 확인하세요", { status: 400 });
  const q = parsed.data,
    card =
      (q.demo ? await snapshot(q) : null) ||
      (await get<Card>(keyFor(q))) ||
      (await snapshot(q));
  if (!card) return new Response("카드를 다시 열어 주세요.", { status: 404 });
  const result = await callJSON(
    "학습 카드 하나에 대한 도우미다. 카드와 evidences만 근거로 짧은 학부생용 한국어로 답한다. 비유 금지. 대화 기록은 근거가 아니다. 외부 질문은 inScope=false, 관련 부분이 있을 때만 안내. {inScope:boolean,sentences:[{text:string,evidenceIds:string[]}]} 문장마다 실제 근거 ID를 별도 배열에 넣는다.",
    JSON.stringify({
      card,
      question: q.question,
      history: q.history.slice(-6),
    }),
    answer,
  );
  if (!result)
    return new Response("응답 생성에 실패했습니다. LLM 설정을 확인하세요.", {
      status: 502,
    });
  const lines = result.sentences
    .filter((s) =>
      s.evidenceIds.every((id) => card.evidences.some((e) => e.id === id)),
    )
    .map(
      (s) =>
        s.text.replace(/\[E\d+\]/g, "") +
        " " +
        s.evidenceIds.map((id) => "[" + id + "]").join(""),
    );
  if (!result.inScope || !lines.length)
    lines.unshift("이 카드의 자료 범위를 벗어난 질문이에요");
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (!lines.length) controller.close();
        else controller.enqueue(encoder.encode(lines.shift() + "\n"));
      },
    }),
    {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}
