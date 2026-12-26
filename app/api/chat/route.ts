import { z } from "zod";
import { snapshot } from "@/lib/snapshots";
import { input, keyFor } from "@/lib/cards";
import { get } from "@/lib/cache";
import {
  ownerId,
  getMessages,
  createSession,
  addMessage,
} from "@/lib/chatStore";
import type { Card } from "@/types";

/**
 * A general chatbot (OpenAI) on the card page: any question about the concept, its meaning
 * or anything else. The card is given as background, not as a limit. Messages are stored in
 * the session; a new session is made on the first question.
 */
const schema = z.object({
  owner: z.string().regex(ownerId),
  sessionId: z.string().regex(ownerId).optional(),
  question: z.string().trim().min(1).max(4000),
  card: input.partial().optional(),
});

function background(card: Card | null) {
  if (!card) return "";
  return JSON.stringify({
    concept: card.concept,
    headline: card.layer1.text,
    definition: card.definition,
    timeline: card.timeline.map((t) => ({
      year: t.year,
      role: t.role,
      title: t.title,
      changed: t.changed,
    })),
    problem: card.layer2?.problem,
    solution: card.layer2?.solution,
  });
}

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return new Response("질문을 확인해 주세요.", { status: 400 });
  const q = parsed.data;
  const key = process.env.LLM_API_KEY;
  if (!key)
    return new Response("LLM_API_KEY가 설정되지 않았어요.", { status: 503 });

  let card: Card | null = null;
  const c = input.safeParse(q.card);
  if (c.success)
    card =
      (c.data.demo ? await snapshot(c.data) : null) ||
      (await get<Card>(keyFor(c.data))) ||
      (await snapshot(c.data));

  let sessionId = q.sessionId;
  let history: { role: "user" | "assistant"; content: string }[] = [];
  if (sessionId) {
    const old = await getMessages(q.owner, sessionId);
    if (!old) return new Response("대화를 찾지 못했어요.", { status: 404 });
    history = old.slice(-16);
  } else {
    sessionId = await createSession(
      q.owner,
      q.question.replace(/\s+/g, " ").slice(0, 40),
      card?.concept || c.data?.concept,
    );
  }
  await addMessage(q.owner, sessionId, { role: "user", content: q.question });

  const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(120000),
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL || "gpt-4.1-mini",
      stream: true,
      temperature: 0.4,
      messages: [
        {
          role: "system",
          content:
            "너는 AI·머신러닝을 공부하는 학부생을 돕는 한국어 챗봇이다. 개념, 용어의 의미, 수식, 논문, 코드 등 어떤 질문이든 답한다. " +
            "답은 Markdown으로 쓰고, 수식은 $...$ 또는 $$...$$ LaTeX로 쓴다. 필요하면 표와 목록을 쓴다. 모르는 것은 모른다고 말한다. " +
            (card
              ? "학생은 아래 학습 카드를 보며 질문하고 있다. 질문이 카드와 관련 있으면 참고하되, 카드 밖의 질문도 자유롭게 답한다. 카드: " +
                background(card)
              : ""),
        },
        ...history,
        { role: "user", content: q.question },
      ],
    }),
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body)
    return new Response("답변을 만들지 못했어요. 잠시 후 다시 시도해 주세요.", {
      status: 502,
      headers: { "X-Session-Id": sessionId },
    });

  const owner = q.owner,
    id = sessionId;
  let answer = "";
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let buffer = "";
  const reader = upstream.body.getReader();
  const stream = new ReadableStream({
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) {
        if (answer.trim())
          await addMessage(owner, id, { role: "assistant", content: answer });
        controller.close();
        return;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      let out = "";
      for (const line of lines) {
        const data = line.replace(/^data:\s*/, "").trim();
        if (!line.startsWith("data:") || !data || data === "[DONE]") continue;
        try {
          const delta = JSON.parse(data).choices?.[0]?.delta?.content;
          if (delta) out += delta;
        } catch {}
      }
      if (out) {
        answer += out;
        controller.enqueue(encoder.encode(out));
      }
    },
    async cancel() {
      await reader.cancel();
      if (answer.trim())
        await addMessage(owner, id, { role: "assistant", content: answer });
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Session-Id": sessionId,
    },
  });
}
