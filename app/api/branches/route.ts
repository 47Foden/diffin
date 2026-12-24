import { branchesOf } from "@/lib/steps/queries";
import { search } from "@/lib/semanticScholar";
import { sameTitle } from "@/lib/titles";
import { get, set, hash } from "@/lib/cache";

/**
 * GET /api/branches?concept=Attention → research lines the keyword can mean, each with
 * its origin paper found on Semantic Scholar. Fewer than two means no choice is needed.
 */
export async function GET(req: Request) {
  const concept = new URL(req.url).searchParams.get("concept")?.trim() || "";
  if (!concept || concept.length > 180)
    return Response.json({ branches: [] }, { status: 400 });
  const key = "branches-v1-" + hash(concept.toLowerCase());
  const hit = await get<unknown[]>(key, 30);
  if (hit) return Response.json({ branches: hit });
  const proposed = await branchesOf(concept);
  const branches = [];
  for (const b of proposed) {
    try {
      const paper = (await search(b.seedTitle)).find((p) =>
        sameTitle(p.title, b.seedTitle),
      );
      if (paper)
        branches.push({
          label: b.label,
          description: b.description,
          seed: { id: paper.id, title: paper.title, year: paper.year },
        });
    } catch {
      // S2 unavailable: keep the LLM's title so the choice still narrows the search.
      branches.push({
        label: b.label,
        description: b.description,
        seed: { title: b.seedTitle, year: b.year },
      });
    }
  }
  if (branches.length) await set(key, branches);
  return Response.json({ branches });
}
