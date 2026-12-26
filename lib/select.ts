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
import type { Step } from "./chain";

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
  chain?: Step[],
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
      ...(p.similarity !== undefined ? { similarity: p.similarity } : {}),
      ...(p.arxivId || p.source === "arxiv"
        ? { arxivId: p.arxivId || p.id }
        : {}),
    };
  }
  function score(c: Citation) {
    const r = relationOf(c.paper),
      s = evaluate(c.paper).signals;
    // SPECTER2 similarity to the origin weighs most: the timeline follows its research line.
    return (
      6 * (c.paper.similarity ?? 0.5) +
      // A checked citation of the origin keeps the timeline on one line of work.
      (citesOrigin(c) ? 2 : 0) +
      (r ? relationScore[r.relation] : 0) +
      (r?.confidence ? confidenceScore[r.confidence] : 0) +
      Number(s.verified) +
      Number(s.adopted) +
      Number(s.suitable) +
      Math.log10(c.paper.citationCount + 1)
    );
  }
  // From the citations API (cites undefined), with a citation sentence, or checked on S2.
  const citesOrigin = (c: Citation) =>
    c.cites === true ||
    !!c.paper.refs?.includes(seed.id) ||
    (c.contexts.length > 0 && c.proposedBy !== "graph") ||
    (c.cites === undefined && !c.proposedBy);
  const inRange = (p: Paper) =>
    p.year >= seed.year - 1 && p.year <= year && p.id !== seed.id;
  const related = citations.filter(
    (c) => inRange(c.paper) && evaluate(c.paper).signals.relation,
  );
  const confident = related
    .filter((c) => relationOf(c.paper)?.confidence !== "low")
    .sort((a, b) => score(b) - score(a));

  const nodes: TimelineNode[] = [
    { ...evaluate(seed), role: "원조", changed: "출발점 · " + seed.title },
  ];
  // The citation chain (S2) already chose the steps by year bucket: assign roles only.
  const chosen = (chain || [])
    .map((s) => ({ s, c: citations.find((c) => c.paper.id === s.id) }))
    .filter((x) => x.c && x.c.paper.year <= year);
  if (chosen.length) {
    const older = chosen.filter((x) => !x.s.frontier);
    const standard =
      older.find((x) => adoption[x.c!.paper.id]?.length) ||
      [...older]
        .filter((x) => year - x.c!.paper.year >= 3)
        .sort((a, b) => b.c!.paper.citationCount - a.c!.paper.citationCount)[0];
    for (const { s, c } of chosen) {
      const node = evaluate(c!.paper);
      nodes.push({
        ...node,
        changed: node.changed || c!.hypothesis || "",
        role: s.frontier ? "최전선" : s === standard?.s ? "표준" : "전환점",
        ...(node.signals.relation ? {} : { relaxed: true }),
      });
    }
    return links(nodes);
  }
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
  // Aim for five papers. Remaining places take weaker candidates, marked "근거 약함":
  // low-confidence relations, verified LLM proposals, papers that cite the origin, the rest.
  const tier = (c: Citation) => {
    const r = relationOf(c.paper);
    if (evaluate(c.paper).signals.relation) return 0;
    if (c.proposedBy === "llm") return 1;
    if (citesOrigin(c)) return 2;
    if (r?.relation === "비교") return 3;
    return 4;
  };
  const rest = citations
    .filter((c) => inRange(c.paper) && !taken(c.paper))
    .sort((a, b) => tier(a) - tier(b) || score(b) - score(a));
  for (const c of rest) {
    if (nodes.length >= MAX_PAPERS) break;
    const frontierFull =
      nodes.filter((n) => n.role === "최전선").length >= limit["최전선"];
    const role: Role =
      c.paper.year >= year - 2 && !frontierFull ? "최전선" : "전환점";
    const node = evaluate(c.paper);
    nodes.push({
      ...node,
      changed: node.changed || c.hypothesis || "",
      role,
      relaxed: true,
    });
  }
  // The origin always comes first, the rest by year.
  return links(nodes);
  /** Origin first, the rest by year, with checked citation links to the origin and earlier steps. */
  function links(all: TimelineNode[]) {
    const ordered = [
      all[0],
      ...all.slice(1).sort((a, b) => a.year - b.year),
    ].slice(0, MAX_PAPERS);
    return ordered.map((n, i) => {
      if (!i) return n;
      const c = citations.find((x) => x.paper.id === n.paperId);
      if (!c) return n;
      const refs = c.paper.refs || [];
      const previous = ordered
        .slice(1, i)
        .reverse()
        .find((p) => refs.includes(p.paperId))?.paperId;
      return {
        ...n,
        cites: { origin: citesOrigin(c), ...(previous ? { previous } : {}) },
      };
    });
  }
}
