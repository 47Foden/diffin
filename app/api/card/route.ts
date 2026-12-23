import { generate, input } from "@/lib/cards";
import { Upstream } from "@/lib/http";
export async function POST(req: Request) {
  const q = input.safeParse(await req.json().catch(() => null));
  if (!q.success) return Response.json({ error: "input" }, { status: 400 });
  try {
    return Response.json(await generate(q.data));
  } catch (e) {
    const status =
      e instanceof Upstream
        ? e.status
        : e instanceof Error && e.message === "seed"
          ? 404
          : 422;
    return Response.json(
      { error: status === 404 ? "seed" : "evidence" },
      { status },
    );
  }
}
