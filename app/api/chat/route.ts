import { z } from "zod";
import { snapshot } from "@/lib/snapshots";
import { input, keyFor } from "@/lib/cards";
import { get } from "@/lib/cache";
import {
  ownerId,
  getMessages,
  addMessage,
  ensureSession,
} from "@/lib/chatStore";
import { completion, llmReason } from "@/lib/llm";
import type { Card } from "@/types";

/**
 * A general chatbot (OpenAI) on the card page: any question about the concept, its meaning
 * or anything else. The card is given as background, not as a limit. Messages are stored in
 * the session; a new session is made on the first question.
 */
const schema = z.object({
  owner: z.string().regex(ownerId),
  sessionId: z.string().regex(ownerId),
  question: z.string().trim().min(1).max(4000),
  /** Title and the page's copy of the conversation, used when the store lost the session. */
  title: z.string().max(120).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(20000),
      }),
    )
    .max(40)
    .optional(),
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

  let card: Card | null = null;
  const c = input.safeParse(q.card);
  if (c.success)
    card =
      (c.data.demo ? await snapshot(c.data) : null) ||
      (await get<Card>(keyFor(c.data))) ||
      (await snapshot(c.data));

  const sessionId = q.sessionId;
  let old = await getMessages(q.owner, sessionId).catch(() => null);
  if (!old) {
    // Without a database the server copy can vanish with its instance: make it again from
    // the page's copy instead of failing.
    await ensureSession(
      q.owner,
      sessionId,
      q.title || q.question.slice(0, 40),
      card?.concept || c.data?.concept,
      c.data ? { concept: c.data.concept } : undefined,
    ).catch(() => {});
    for (const m of q.history || [])
      await addMessage(q.owner, sessionId, m).catch(() => {});
    old = q.history || [];
  }
  const history = old.slice(-16);
  await addMessage(q.owner, sessionId, { role: "user", content: q.question });

  let upstream: Response;
  try {
    upstream = await completion(
      {
        stream: true,
        temperature: 0.4,
        messages: [
          {
            role: "system",
            content:
              "너는 AI·머신러닝을 공부하는 학부생을 돕는 한국어 챗봇이다. 개념, 용어의 의미, 수식, 논문, 코드 등 어떤 질문이든 답한다. " +
              "답은 Markdown으로 쓰고, 수식은 $...$ 또는 $$...$$ LaTeX로 쓴다. 필요하면 표와 목록을 쓴다. 모르는 것은 모른다고 말한다. " +
              (card
                ? "학생은 아래 연구 흐름 카드를 보며 질문하고 있다. 질문이 카드와 관련 있으면 참고하되, 카드 밖의 질문도 자유롭게 답한다. 카드: " +
                  background(card)
                : ""),
          },
          ...history,
          { role: "user", content: q.question },
        ],
      },
      120000,
    );
  } catch (e) {
    // The reason (wrong key, unknown model, used-up quota) is shown in the chat.
    return new Response(llmReason(e), { status: 502 });
  }
  if (!upstream.body)
    return new Response("LLM 응답이 비어 있어요.", { status: 502 });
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
