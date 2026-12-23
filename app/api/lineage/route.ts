import { research } from "@/lib/pipeline";
import { Upstream } from "@/lib/http";
export async function GET(req: Request) {
  const concept = new URL(req.url).searchParams.get("concept")?.trim();
  if (!concept || concept.length > 180)
    return Response.json({ error: "concept" }, { status: 400 });
  try {
    const q = new URL(req.url).searchParams;
    const data = await research(
      concept,
      q.get("purpose") === "latest" ? "latest" : "flow",
      q.get("context") || undefined,
    );
    return Response.json(data || { error: "seed" }, {
      status: data ? 200 : 404,
    });
  } catch (e) {
    console.error(e);
    return Response.json(
      { error: "search" },
      { status: e instanceof Upstream ? e.status : 502 },
    );
  }
}
