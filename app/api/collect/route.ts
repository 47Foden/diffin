import { collect } from "@/lib/collect";
import { lineage } from "@/lib/semanticScholar";
import { Upstream } from "@/lib/http";
export async function GET(req: Request) {
  const term = new URL(req.url).searchParams.get("concept")?.trim();
  if (!term || term.length > 180) return Response.json(null, { status: 400 });
  try {
    const l = await lineage(term);
    return l
      ? Response.json(await collect(term, l.seed, l.followups))
      : Response.json(null, { status: 404 });
  } catch (e) {
    console.warn(String(e));
    return Response.json(null, {
      status: e instanceof Upstream ? e.status : 502,
    });
  }
}
