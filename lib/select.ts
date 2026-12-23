import type {
  Paper,
  Citation,
  Relation,
  Purpose,
  TimelineNode,
  Role,
} from "@/types";
import type { Reviews, Adoptions } from "./collect";
export function buildTimeline(
  seed: Paper,
  citations: Citation[],
  relations: Relation[],
  survey: Paper | null,
  frontier: Paper[],
  reviews: Reviews,
  adoption: Adoptions,
  purpose: Purpose,
) {
  const year = new Date().getFullYear();
  function evaluate(p: Paper) {
    const r = relations.find((x) => x.paperId === p.id);
    const signals = {
      relation: r?.relation === "확장" || r?.relation === "대체",
      verified: !!(p.venue.trim() || reviews[p.id]?.length),
      adopted: !!adoption[p.id]?.length,
      suitable: !!(
        p.venue.trim() ||
        survey ||
        (p.passages?.length &&
          p.abstract.length > 0 &&
          p.abstract.length <= 1500)
      ),
    };
    return {
      paperId: p.id,
      title: p.title,
      year: p.year,
      changed: r?.changed || "",
      signals,
    };
  }
  const ranked = [...citations].sort(
    (a, b) => b.paper.citationCount - a.paper.citationCount,
  );
  const nodes: TimelineNode[] = [
    { ...evaluate(seed), role: "원조", changed: "출발점 · " + seed.title },
  ];
  function fill(min: number) {
    const available = ranked.filter(({ paper }) => {
      const s = evaluate(paper).signals;
      return (
        paper.year >= seed.year &&
        paper.year <= year &&
        s.relation &&
        Number(s.verified) + Number(s.adopted) + Number(s.suitable) >= min
      );
    });
    function pick(role: Role, papers: Paper[], limit: number) {
      for (const p of papers) {
        if (nodes.filter((n) => n.role === role).length >= limit) break;
        if (nodes.some((n) => n.paperId === p.id)) continue;
        nodes.push({
          ...evaluate(p),
          role,
          ...(min === 1 ? { relaxed: true } : {}),
        });
      }
    }
    const influential = available
      .filter((c) => c.isInfluential || !!c.origin)
      .map((c) => c.paper);
    const adopted = available
      .map((c) => c.paper)
      .filter((p) => adoption[p.id]?.length);
    pick(
      "표준",
      adopted.length ? adopted : influential.filter((p) => year - p.year >= 3),
      1,
    );
    pick(
      "최전선",
      frontier.filter((p) => available.some((c) => c.paper.id === p.id)),
      purpose === "latest" ? 2 : 1,
    );
    pick("전환점", influential, 2);
  }
  fill(2);
  if (nodes.length < 4) fill(1);
  return nodes.sort((a, b) => a.year - b.year);
}
