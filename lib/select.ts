import type {
  Paper,
  Citation,
  Relation,
  Purpose,
  TimelineNode,
  Role,
} from "@/types";
import type { Reviews, Adoptions } from "./collect";
import { normalize } from "./openreview";

export const MAX_PAPERS = 5;
/** Slots per purpose, including the origin paper. */
const slots: Record<Purpose, Record<Exclude<Role, "원조">, number>> = {
  flow: { 전환점: 2, 표준: 1, 최전선: 1 },
  latest: { 전환점: 1, 표준: 1, 최전선: 2 },
};
const relationScore = { 대체: 3, 확장: 2, 비교: 0, "단순 언급": 0 } as const;
const confidenceScore = { high: 2, medium: 1, low: 0 } as const;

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
  const relationOf = (p: Paper) => relations.find((x) => x.paperId === p.id);
  function evaluate(p: Paper) {
    const r = relationOf(p);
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
  function score(c: Citation) {
    const r = relationOf(c.paper),
      s = evaluate(c.paper).signals;
    return (
      (r ? relationScore[r.relation] : 0) +
      (r?.confidence ? confidenceScore[r.confidence] : 0) +
      Number(s.verified) +
      Number(s.adopted) +
      Number(s.suitable) +
      Math.log10(c.paper.citationCount + 1)
    );
  }
  const inRange = (p: Paper) =>
    p.year >= seed.year && p.year <= year && p.id !== seed.id;
  const related = citations.filter(
    (c) => inRange(c.paper) && evaluate(c.paper).signals.relation,
  );
  const confident = related
    .filter((c) => relationOf(c.paper)?.confidence !== "low")
    .sort((a, b) => score(b) - score(a));

  const nodes: TimelineNode[] = [
    { ...evaluate(seed), role: "원조", changed: "출발점 · " + seed.title },
  ];
  const limit = slots[purpose];
  const taken = (p: Paper) => nodes.some((n) => n.paperId === p.id);
  // Two turning points that describe the same change count as one.
  const sameChange = (p: Paper, role: Role) => {
    const key = normalize(relationOf(p)?.changed || "");
    return (
      role === "전환점" &&
      !!key &&
      nodes.some((n) => {
        if (n.role !== "전환점") return false;
        const other = normalize(n.changed);
        return other && (other.includes(key) || key.includes(other));
      })
    );
  };
  function pick(
    role: Exclude<Role, "원조">,
    pool: Citation[],
    relaxed = false,
  ) {
    for (const { paper } of pool) {
      if (nodes.filter((n) => n.role === role).length >= limit[role]) return;
      if (taken(paper) || sameChange(paper, role)) continue;
      nodes.push({ ...evaluate(paper), role, ...(relaxed ? { relaxed } : {}) });
    }
  }
  const adopted = confident.filter((c) => adoption[c.paper.id]?.length);
  const mature = [...confident]
    .filter((c) => year - c.paper.year >= 3)
    .sort((a, b) => b.paper.citationCount - a.paper.citationCount);
  // Recent papers, those the frontier ranking (citations per year) put first.
  const recent = confident
    .filter((c) => c.paper.year >= year - 2)
    .sort(
      (a, b) =>
        Number(frontier.some((p) => p.id === b.paper.id)) -
          Number(frontier.some((p) => p.id === a.paper.id)) ||
        score(b) - score(a),
    );
  pick("표준", adopted.length ? adopted : mature);
  pick("최전선", recent);
  pick("전환점", confident);
  // Fill only when the card would otherwise be too thin, and say so.
  if (nodes.length < 3) {
    const weak = related
      .filter((c) => relationOf(c.paper)?.confidence === "low")
      .sort((a, b) => score(b) - score(a));
    pick("전환점", weak, true);
  }
  return nodes.sort((a, b) => a.year - b.year).slice(0, MAX_PAPERS);
}
