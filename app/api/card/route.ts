import { get } from "@/lib/cache";
import type { Card } from "@/types";
import { generate, input, Insufficient, keyFor, cardDays } from "@/lib/cards";
import { snapshot } from "@/lib/snapshots";
import { Upstream } from "@/lib/http";
export async function POST(req: Request) {
  const q = input.safeParse(await req.json().catch(() => null));
  if (!q.success) return Response.json({ error: "input" }, { status: 400 });
  async function run(progress?: (stage: number) => void) {
    const start = Date.now();
    try {
      if (!process.env.LLM_API_KEY && !q.data!.demo) {
        const demo = await snapshot(q.data!);
        if (demo) return { status: 200, data: { ...demo, saved: true } };
      }
      const data = await generate(q.data!, (stage) => {
        console.info(
          "card",
          ["seed", "citations", "relations", "write"][stage],
          Date.now() - start,
          "ms",
        );
        progress?.(stage);
      });
      return { status: 200, data };
    } catch (e) {
      const reason =
        e instanceof Upstream
          ? e.status === 429
            ? "rate-limited"
            : "upstream"
          : e instanceof Error && e.message === "seed"
            ? "no-seed"
            : e instanceof Insufficient
              ? e.discovery.reason || "no-followups"
              : "card-failed";
      const status =
        reason === "rate-limited"
          ? 429
          : reason === "no-seed"
            ? 404
            : reason === "card-failed"
              ? 500
              : e instanceof Upstream
                ? e.status
                : 422;
      console.warn("card", reason, status, Date.now() - start, "ms");
      const old = await get<Card>(keyFor(q.data!));
      if (old) return { status: 200, data: { ...old, stale: true } };
      const demo = await snapshot(q.data!);
      return demo
        ? { status: 200, data: { ...demo, saved: true } }
        : {
            status,
            data: {
              reason,
              provider:
                e instanceof Insufficient ? e.discovery.provider : undefined,
              discovery: e instanceof Insufficient ? e.discovery : undefined,
              error:
                status === 404 ? "seed" : status === 429 ? "rate" : "evidence",
            },
          };
    }
  }
  if (!req.headers.get("accept")?.includes("text/event-stream")) {
    const { data, status } = await run();
    return Response.json(data, { status });
  }
  const stream = new ReadableStream({
    async start(c) {
      const send = (event: unknown) => {
        if (!req.signal.aborted)
          c.enqueue(
            new TextEncoder().encode("data: " + JSON.stringify(event) + "\n\n"),
          );
      };
      const key = keyFor(q.data!);
      if (!q.data!.demo && !(await get<Card>(key, cardDays(q.data!)))) {
        const previous = await get<Card>(key);
        if (previous) send({ previous });
      }
      send(await run((stage) => send({ stage })));
      if (!req.signal.aborted) c.close();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
