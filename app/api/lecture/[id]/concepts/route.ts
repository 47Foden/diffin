import { get } from "@/lib/cache";
import type { Lecture } from "@/lib/lecture";
import { keyFor } from "@/lib/cards";
import type { Card } from "@/types";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const l = await get<Lecture>("lecture-" + id);
  if (!l) return Response.json({ error: "lecture" }, { status: 404 });
  const concepts = await Promise.all(
    l.concepts.map(async (c) => {
      let size = 0;
      for (const purpose of ["flow", "latest"] as const)
        for (const lectureId of [id, undefined]) {
          const card = await get<Card>(
            keyFor({ concept: c.englishTerm, purpose, lectureId }),
          );
          size = Math.max(size, card?.timeline.length || 0);
        }
      return {
        ...c,
        activity: size >= 5 ? "high" : size ? "normal" : "unknown",
      };
    }),
  );
  return Response.json({ concepts });
}
