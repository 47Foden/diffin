import { collect } from "@/lib/collect";
import { lineage } from "@/lib/lineage";
import { Upstream } from "@/lib/http";
export async function GET(req: Request) {
  const term = new URL(req.url).searchParams.get("concept")?.trim();
  if (!term || term.length > 180) return Response.json(null, { status: 400 });
  try {
    const l = await lineage(term);
    return l
      ? Response.json({
          provider: l.provider,
          related: l.open?.related,
          ...(await collect(l.englishTerm, l.seed, l.followups, l.open)),
        })
      : Response.json(null, { status: 404 });
  } catch (e) {
    console.warn(String(e));
    return Response.json(null, {
      status: e instanceof Upstream ? e.status : 502,
    });
  }
}
