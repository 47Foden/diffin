import { readFile } from "node:fs/promises";
import { demos } from "./demos";
import type { Input } from "./cards";
import type { Card } from "@/types";
export function snapshotPath(q: Input) {
  const index = demos.findIndex(
    (c) => c.toLowerCase() === q.concept.toLowerCase(),
  );
  if (index < 0 || q.lectureEvidence || q.lectureId || q.learnedContext)
    return null;
  return "data/cache/demo-" + index + "-" + q.purpose + ".json";
}
export async function snapshot(q: Input): Promise<Card | null> {
  const file = snapshotPath(q);
  if (!file) return null;
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}
