import { request, sleep } from "./http";
import { get, set, hash } from "./cache";

/**
 * TypeSafe JEV, a decision model: send a state and typed questions, get probabilities back
 * (noul: P(yes); choice: probabilities per option; score: expected level index).
 * POST https://api.typesafe.ai/v1/systemone with Authorization: Bearer $TYPESAFE_API_KEY.
 */
const base = () =>
  (process.env.TYPESAFE_API_BASE || "https://api.typesafe.ai").replace(
    /\/$/,
    "",
  );
export const jevModel = () => process.env.JEV_MODEL || "jev-latest";
export const jevEnabled = () => !!process.env.TYPESAFE_API_KEY?.trim();

export type Question =
  | { type: "noul"; instructions: unknown }
  | { type: "choice"; instructions: unknown; criteria: Record<string, unknown> }
  | { type: "score"; instructions: unknown; criteria: unknown[] };
export type Answer =
  | { type: "noul"; noul: number }
  | {
      type: "choice";
      choice: string;
      confidence: number;
      probabilities: Record<string, number>;
    }
  | {
      type: "score";
      score: number;
      confidence: number;
      probabilities: Record<string, number>;
      legend?: Record<string, unknown>;
    };

// A few requests at a time.
let active = 0;
async function slot<T>(fn: () => Promise<T>) {
  while (active >= 4) await sleep(50);
  active++;
  try {
    return await fn();
  } finally {
    active--;
  }
}

/** One decision request; null when JEV is not configured or the call fails. */
export async function decide(
  state: unknown,
  questions: Record<string, Question>,
): Promise<Record<string, Answer> | null> {
  const key = process.env.TYPESAFE_API_KEY?.trim();
  if (!key) return null;
  const body = { model: jevModel(), state, questions };
  const k = "jev-v1-" + hash(JSON.stringify(body));
  const hit = await get<Record<string, Answer>>(k, 30);
  if (hit) return hit;
  try {
    const res = await slot(() =>
      request(
        base() + "/v1/systemone",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + key,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15000),
        },
        2,
      ),
    );
    const answers = (await res.json()).answers as
      Record<string, Answer> | undefined;
    if (!answers) return null;
    await set(k, answers);
    return answers;
  } catch (e) {
    console.warn("JEV decision failed", String(e));
    return null;
  }
}

export const noul = (a?: Answer) =>
  a?.type === "noul" && Number.isFinite(a.noul) ? clamp(a.noul) : undefined;
/** A score answer (expected level index) mapped to 0–1. */
export const level = (a: Answer | undefined, levels: number) =>
  a?.type === "score" && Number.isFinite(a.score)
    ? clamp(a.score / Math.max(1, levels - 1))
    : undefined;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
