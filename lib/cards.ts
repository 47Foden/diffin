import { snapshot } from "./snapshots";
import { lecturePages } from "./lecture";
import { z } from "zod";
import { get, set, hash } from "./cache";
import type { Card, Discovery } from "@/types";
import { research } from "./pipeline";
import { evidenceFor, writeCard } from "./steps/card";
import { describeRelated, pickRelated, reason as why } from "./steps/related";
export const input = z.object({
  demo: z.boolean().optional(),
  concept: z.string().trim().min(1).max(180),
  // One timeline covers the flow up to recent papers; "latest" is kept for old links and
  // is treated as "flow".
  purpose: z.enum(["flow", "latest"]).catch("flow"),
  learnedContext: z.string().max(500).optional(),
  lectureId: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  lectureEvidence: z
    .array(
      z.object({
        page: z.number().int().positive(),
        text: z.string().max(1500),
      }),
    )
    .max(100)
    .optional(),
});
export type Input = z.infer<typeof input>;
export const keyFor = (q: Input) =>
  "card-v6-" +
  hash(
    JSON.stringify([
      q.concept.trim().toLowerCase(),
      q.learnedContext || "",
      q.lectureId || "",
      q.lectureId ? null : q.lectureEvidence,
    ]),
  );
/** reason: "no-followups" (lineage too thin), "card-failed" (writing failed) or "model" (no LLM key). */
export class Insufficient extends Error {
  constructor(public discovery: Discovery) {
    super("evidence");
  }
}
export const cardDays = (_q: Input) => 3;
export async function generate(q: Input, progress?: (n: number) => void) {
  const key = keyFor(q);
  if (q.demo) {
    const saved = await snapshot(q);
    if (saved) return { ...saved, saved: true };
  }
  const hit = await get<Card>(key, cardDays(q));
  if (hit) return hit;
  progress?.(0);
  const pages = q.lectureId
    ? await lecturePages(q.lectureId, q.concept)
    : q.lectureEvidence;
  const data = await research(
    q.concept,
    "flow",
    q.learnedContext || pages?.[0]?.text.slice(0, 500),
    progress,
    q.learnedContext,
  );
  if (!data) throw new Error("seed");
  const used = new Set(data.timeline.map((n) => n.paperId));
  const related = (
    data.open?.related || data.followups.map((c) => c.paper)
  ).map((p) => ({ ...p, why: why(p, data.followups) }));
  const discovery: Discovery = {
    provider: data.provider,
    seed: data.seed,
    seedSource: data.seedSource,
    // A few papers to read with the timeline, each with its reasons (lib/steps/related.ts).
    related: await describeRelated(
      pickRelated(
        related.filter((p) => !used.has(p.id)),
        data.followups,
        data.timeline,
        data.scopes,
        data.focus,
      ).map((p) => ({
        ...p,
        ...(data.verdicts?.[p.id] ? { jev: data.verdicts[p.id] } : {}),
        ...(data.scopes?.[p.id] ? { scope: data.scopes[p.id] } : {}),
      })),
      data.timeline,
    ),
  };
  // The origin plus at least one follow-up make a timeline. Without a model the card is
  // still built from the papers' own sentences.
  if (data.timeline.length < 2)
    throw new Insufficient({
      ...discovery,
      related: await describeRelated(related.slice(0, 6)),
      reason: "no-followups",
    });
  progress?.(3);
  const result = await writeCard(
    q.concept,
    data.timeline,
    evidenceFor(data, pages),
    "flow",
  );
  if (!result) throw new Insufficient({ ...discovery, reason: "card-failed" });
  if (data.judge) result.judge = data.judge;
  if (data.definition) result.definition = data.definition;
  if (data.focus) result.focus = data.focus;
  result.discovery = discovery;
  // A summary that fell back to raw abstract sentences is not kept: the next visit retries.
  if (!result.layer4.some((d) => d.auto)) await set(key, result);
  return result;
}
