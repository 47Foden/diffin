import { lineage } from "./lineage";
import { classifyRelations } from "./steps/relations";
import { collect } from "./collect";
import { buildTimeline } from "./select";
import type { Purpose } from "@/types";
export async function research(
  concept: string,
  purpose: Purpose,
  context?: string,
  progress?: (stage: number) => void,
) {
  const l = await lineage(concept, context, progress);
  if (!l) return null;
  progress?.(2);
  const relations = await classifyRelations(l.seed, l.followups);
  const extra = await collect(l.englishTerm, l.seed, l.followups);
  const timeline = buildTimeline(
    l.seed,
    l.followups,
    relations,
    extra.survey,
    extra.frontier,
    extra.reviews,
    extra.adoption,
    purpose,
  );
  return { ...l, ...extra, relations, timeline };
}
