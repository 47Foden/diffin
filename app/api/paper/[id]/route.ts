import { paperVisual } from "@/lib/steps/visual";

/** A paper's model and experiments as chart data, read from its full text (arXiv). */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[\w.:-]{4,80}$/.test(id))
    return Response.json({ error: "잘못된 논문 ID" }, { status: 400 });
  const v = await paperVisual(id).catch((e) => {
    console.warn("paper visual", id, String(e));
    return null;
  });
  if (!v)
    return Response.json(
      { error: "정리할 내용을 찾지 못했어요" },
      { status: 404 },
    );
  return Response.json(v, {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
