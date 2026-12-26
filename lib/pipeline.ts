import { lineage } from "./lineage";
import { classifyRelations } from "./steps/relations";
import { collect } from "./collect";
import { buildTimeline } from "./select";
import { judgePair, judgeTimeline } from "./steps/judge";
import { jevEnabled, jevModel } from "./jev";
import { scopeOf } from "./steps/scope";
import type { Purpose, Paper, TimelineNode } from "@/types";
export async function research(
  concept: string,
  purpose: Purpose,
  context?: string,
  progress?: (stage: number) => void,
  /** What the student typed as the direction to follow (not lecture text). */
  direction?: string,
) {
  const l = await lineage(concept, context, progress, direction);
  if (!l) return null;
  progress?.(2);
  const [relations, extra] = await Promise.all([
    classifyRelations(l.seed, l.followups),
    collect(l.englishTerm, l.seed, l.followups, l.open),
  ]);
  const timeline = buildTimeline(
    l.seed,
    l.followups,
    relations,
    extra.survey,
    extra.frontier,
    extra.reviews,
    extra.adoption,
    purpose,
    l.chains?.[purpose],
  );
  // Scope and field of each step (core / transfer to another field), from JEV or the LLM.
  const scoped = timeline.map((n) => {
    const sc = l.scopes?.[n.paperId];
    const kind = scopeOf(sc);
    return sc && kind
      ? {
          ...n,
          scope: {
            kind,
            domain: sc.domain,
            source: sc.source,
            ...(l.focus && sc.fitsFocus !== undefined
              ? { fits: sc.fitsFocus }
              : {}),
          },
        }
      : n;
  });
  const judged = await withJev(l, scoped);
  return { ...l, ...extra, relations, ...judged };
}

/**
 * JEV on the finished timeline: each step's candidate verdict (from the lineage), whether it
 * continues the step before it, and how coherent the whole line is. Skipped without a key.
 */
async function withJev(
  l: NonNullable<Awaited<ReturnType<typeof lineage>>>,
  timeline: TimelineNode[],
): Promise<{
  timeline: TimelineNode[];
  judge?: { coherence: number; model: string };
}> {
  if (!jevEnabled()) return { timeline };
  const paperOf = (id: string): Paper | undefined =>
    id === l.seed.id
      ? l.seed
      : l.followups.find((c) => c.paper.id === id)?.paper;
  const nodes = await Promise.all(
    timeline.map(async (n, i) => {
      const verdict = l.verdicts?.[n.paperId];
      if (!i || !verdict) return n;
      const prev = paperOf(timeline[i - 1].paperId);
      const c = l.followups.find((x) => x.paper.id === n.paperId);
      const pair =
        prev && c ? await judgePair(l.englishTerm, l.seed, prev, c) : null;
      // A confident JEV verdict settles the evidence label; an unsure one leaves it to the
      // LLM relation (signals.relation), as before.
      const relaxed =
        verdict.band === "accept"
          ? false
          : verdict.band === "reject"
            ? true
            : n.relaxed;
      return {
        ...n,
        relaxed,
        jev: {
          ...verdict,
          ...(pair?.continues !== undefined
            ? { continues: pair.continues }
            : {}),
          ...(pair?.previousRelation
            ? { previousRelation: pair.previousRelation }
            : {}),
        },
      };
    }),
  );
  const papers = nodes
    .map((n) => paperOf(n.paperId))
    .filter((p): p is Paper => !!p);
  const coherence = await judgeTimeline(l.englishTerm, papers);
  return {
    timeline: nodes,
    ...(coherence !== undefined
      ? { judge: { coherence, model: jevModel() } }
      : {}),
  };
}
