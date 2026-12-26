import { ownerId, getMessages, deleteSession } from "@/lib/chatStore";

function ids(req: Request, id: string) {
  const owner = req.headers.get("x-diffin-owner") || "";
  return ownerId.test(owner) && ownerId.test(id) ? owner : null;
}

/** The messages of one session. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const owner = ids(req, id);
  if (!owner) return Response.json({ error: "id" }, { status: 400 });
  const messages = await getMessages(owner, id).catch(() => null);
  if (!messages) return Response.json({ error: "없는 대화" }, { status: 404 });
  return Response.json(
    { messages },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Deletes a session and its messages. */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const owner = ids(req, id);
  if (!owner) return Response.json({ error: "id" }, { status: 400 });
  const ok = await deleteSession(owner, id).catch(() => false);
  return ok
    ? new Response(null, { status: 204 })
    : Response.json({ error: "삭제하지 못했어요" }, { status: 404 });
}
