import { z } from "zod";
import { paperVisual } from "@/lib/steps/visual";
import { llmReason } from "@/lib/llm";

const hint = z.object({
  title: z.string().max(400).optional(),
  abstract: z.string().max(8000).optional(),
  arxivId: z.string().max(40).optional(),
});

/**
 * A paper's model and experiments as chart data: the paper is read (arXiv full text, else
 * the abstract) and given to the LLM when it is opened. A failure says why.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[\w.:-]{4,80}$/.test(id))
    return Response.json({ error: "잘못된 논문 ID" }, { status: 400 });
  const h = hint.safeParse(await req.json().catch(() => ({})));
  try {
    const v = await paperVisual(id, h.success ? h.data : {});
    if (!v)
      return Response.json(
        { error: "논문 본문과 초록을 찾지 못했어요." },
        { status: 404 },
      );
    return Response.json(v);
  } catch (e) {
    console.warn("paper visual", id, String(e));
    return Response.json({ error: llmReason(e) }, { status: 502 });
  }
}
