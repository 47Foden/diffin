import { z } from "zod";
import {
  ownerId,
  listSessions,
  createSession,
  usesDatabase,
} from "@/lib/chatStore";

const owner = (req: Request) => {
  const o = req.headers.get("x-diffin-owner") || "";
  return ownerId.test(o) ? o : null;
};

/** The exploration sessions of one browser (owner ID from localStorage), newest first. */
export async function GET(req: Request) {
  const o = owner(req);
  if (!o) return Response.json({ error: "owner" }, { status: 400 });
  let failure = "";
  const sessions = await listSessions(o).catch((e) => {
    console.warn("sessions", String(e));
    failure = String(e instanceof Error ? e.message : e).slice(0, 200);
    return null;
  });
  // The address is there but the database did not answer: say so, with its reason.
  if (!sessions)
    return Response.json(
      {
        error: "탐색 기록을 불러오지 못했어요",
        stored: "error",
        detail: failure,
      },
      { status: 502 },
    );
  return Response.json(
    { sessions, stored: usesDatabase() ? "database" : "local" },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const body = z.object({
  id: z.string().regex(ownerId).optional(),
  title: z.string().trim().min(1).max(120),
  query: z.object({
    concept: z.string().trim().min(1).max(200),
    context: z.string().max(500).optional(),
    lectureId: z.string().max(100).optional(),
    demo: z.boolean().optional(),
  }),
});

/** A new session for one search (탐색하기); the card page makes it when it opens. */
export async function POST(req: Request) {
  const o = owner(req);
  const b = body.safeParse(await req.json().catch(() => null));
  if (!o || !b.success)
    return Response.json({ error: "요청을 확인해 주세요" }, { status: 400 });
  const id = await createSession(
    o,
    b.data.title,
    b.data.query.concept,
    b.data.query,
    b.data.id,
  ).catch((e) => {
    console.warn("create session", String(e));
    return null;
  });
  return id
    ? Response.json({ id })
    : Response.json({ error: "세션을 만들지 못했어요" }, { status: 502 });
}
