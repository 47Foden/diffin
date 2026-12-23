import { snapshot } from "./snapshots";
import { lecturePages } from "./lecture";
import { z } from "zod";
import { get, set, hash } from "./cache";
import type { Card } from "@/types";
import { research } from "./pipeline";
import { evidenceFor, writeCard } from "./steps/card";
export const input = z.object({
  demo: z.boolean().optional(),
  concept: z.string().trim().min(1).max(180),
  purpose: z.enum(["flow", "latest"]),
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
  "card-" +
  hash(
    JSON.stringify([
      q.concept.trim().toLowerCase(),
      q.purpose,
      q.learnedContext || "",
      q.lectureId || "",
      q.lectureId ? null : q.lectureEvidence,
    ]),
  );
export async function generate(q: Input, progress?: (n: number) => void) {
  const key = keyFor(q);
  if (q.demo) {
    const saved = await snapshot(q);
    if (saved) return { ...saved, saved: true };
  }
  const hit = await get<Card>(key);
  if (hit) return hit;
  progress?.(0);
  const pages = q.lectureId
    ? await lecturePages(q.lectureId, q.concept)
    : q.lectureEvidence;
  const data = await research(
    q.concept,
    q.purpose,
    q.learnedContext || pages?.[0]?.text.slice(0, 500),
    progress,
  );
  if (!data) throw new Error("seed");
  if (data.timeline.length < 4) throw new Error("evidence");
  progress?.(3);
  const result = await writeCard(
    q.concept,
    data.timeline,
    evidenceFor(data, pages),
    q.purpose,
  );
  if (!result) throw new Error("evidence");
  await set(key, result);
  return result;
}
