import { ownerId, listSessions, usesDatabase } from "@/lib/chatStore";

/** The chat sessions of one browser (owner ID from localStorage), newest first. */
export async function GET(req: Request) {
  const owner = req.headers.get("x-diffin-owner") || "";
  if (!ownerId.test(owner))
    return Response.json({ error: "owner" }, { status: 400 });
  const sessions = await listSessions(owner).catch((e) => {
    console.warn("chat sessions", String(e));
    return null;
  });
  if (!sessions)
    return Response.json(
      { error: "대화 목록을 불러오지 못했어요" },
      { status: 502 },
    );
  return Response.json(
    { sessions, stored: usesDatabase() ? "database" : "local" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
