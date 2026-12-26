import { cosine, type Vector } from "./semanticScholar";
import type { Paper, Citation, Purpose, Verdict, Scope, Focus } from "@/types";
import { scopeOf } from "./steps/scope";
import { fitOf } from "./steps/focus";

/**
 * Builds the timeline as a chain: the period from the origin to now is cut into year
 * buckets, and each bucket gets the best paper that follows the previous step. After each
 * pick the picked paper's own citing papers join the pool, so the next step can be a paper
 * that cites it (forward citation chaining). Scores combine diversity (MMR on SPECTER2
 * vectors), checked citation links, citation velocity and expert signals.
 */
export type Bucket = {
  from: number;
  to: number;
  slots: number;
  frontier: boolean;
};
export type Step = { id: string; frontier: boolean };

/** SPECTER2 similarity below this: another topic. Above the upper bound: a near copy. */
export const SIM_FLOOR = 0.6;
export const SIM_CEILING = 0.985;
/** At least this many steps should develop the mechanism itself (scope "core"). */
export const MIN_CORE = 3;
const LAMBDA = 0.7;

/**
 * Year buckets between the origin and now. Only the origin may be old: the middle steps
 * start at most 9 years back (5 for "latest"), and the last 1–2 years are the frontier.
 */
export function bucketsFor(
  origin: number,
  now: number,
  purpose: Purpose,
): Bucket[] {
  const frontierFrom = now - 1;
  const middles = purpose === "flow" ? 3 : 2;
  const start = Math.max(origin + 1, now - (purpose === "flow" ? 9 : 5));
  const end = frontierFrom - 1;
  const buckets: Bucket[] = [];
  if (end >= start) {
    const span = end - start + 1;
    const n = Math.min(middles, span);
    for (let i = 0; i < n; i++) {
      const from = start + Math.floor((span * i) / n);
      const to = start + Math.floor((span * (i + 1)) / n) - 1;
      // Fewer years than buckets: one bucket takes the remaining slots.
      buckets.push({
        from,
        to,
        slots: i === n - 1 ? middles - n + 1 : 1,
        frontier: false,
      });
    }
  }
  buckets.push({
    from: Math.max(frontierFrom, origin + 1),
    to: now,
    slots: purpose === "flow" ? 1 : 2,
    frontier: true,
  });
  return buckets;
}

/**
 * JEV's part of the score (0 without a verdict): continues the origin's method, replaces or
 * extends it, fixes its limitation, size of the change and strength of the evidence.
 * A confident verdict adds a little more; an unsure one counts as judged.
 */
export function jevScore(v?: Verdict) {
  if (!v) return 0;
  const changes =
    v.relation.probabilities.replaces + v.relation.probabilities.extends;
  return (
    0.3 * v.sameLine +
    0.2 * changes +
    0.1 * v.solvesLimit +
    0.05 * v.changeSize +
    0.05 * v.evidence +
    (v.band === "accept" ? 0.05 : 0)
  );
}

const velocity = (p: Paper, now: number) =>
  p.citationCount / Math.max(1, now - p.year + 1);

export async function buildChain(
  seed: Paper,
  pool: Citation[],
  purpose: Purpose,
  vecs: Map<string, Vector>,
  expand?: (id: string) => Promise<Citation[]>,
  now = new Date().getFullYear(),
  verdicts?: Map<string, Verdict>,
  scopes?: Map<string, Scope>,
  focus?: Focus | null,
): Promise<Step[]> {
  const candidates = new Map(pool.map((c) => [c.paper.id, c]));
  const origin = vecs.get(seed.id)?.vector;
  const simTo = (id: string, other?: number[]) => {
    const v = vecs.get(id)?.vector;
    return v && other ? cosine(v, other) : undefined;
  };
  const chosen: string[] = [];
  const steps: Step[] = [];
  const cites = (c: Citation, id: string) =>
    !!c.paper.refs?.includes(id) || (id === seed.id && c.cites === true);
  function score(c: Citation, prev: string) {
    const so = simTo(c.paper.id, origin);
    // MMR: close to the origin's line of work, far from steps already chosen.
    const redundancy = Math.max(
      0,
      ...chosen.map((id) => simTo(c.paper.id, vecs.get(id)?.vector) ?? 0),
    );
    return (
      LAMBDA * (so ?? 0.75) -
      (1 - LAMBDA) * redundancy +
      (cites(c, prev) ? 0.25 : 0) +
      (cites(c, seed.id) ? 0.1 : 0) +
      0.06 * Math.log10(velocity(c.paper, now) + 1) +
      (c.isInfluential ? 0.05 : 0) +
      (c.proposedBy === "llm" || c.proposedBy === "survey" ? 0.08 : 0) +
      jevScore(verdicts?.get(c.paper.id)) +
      scopeScore(c.paper.id, prev)
    );
  }
  // Balance: the mechanism itself should develop (core), with at most one transfer to
  // another field; applications are not steps. With a direction from the student, steps in
  // that direction take the place of core steps, and transfers into it are not limited.
  const kind = (id: string) => scopeOf(scopes?.get(id));
  const fit = (id: string) => fitOf(focus, scopes?.get(id));
  const fits = (id: string) => (fit(id) ?? 0) >= 0.5;
  /** Off the direction: a field the student did not ask for (general methods stay in). */
  const otherField = (sc: Scope) =>
    !!focus?.domain &&
    sc.domain !== focus.domain &&
    sc.domain !== "general" &&
    !(focus.domain === "multimodal" || sc.domain === "multimodal");
  function scopeScore(id: string, prev: string) {
    const sc = scopes?.get(id);
    if (!sc) return 0;
    const sameFieldTransfer =
      !focus &&
      kind(id) === "domain_transfer" &&
      scopes?.get(prev)?.domain === sc.domain;
    return (
      0.3 * sc.usesMechanism +
      (focus ? 0.1 : 0.2) * sc.scope.core -
      (sameFieldTransfer ? 0.15 : 0) +
      (focus ? 0.35 * (fit(id) ?? 0.5) - (otherField(sc) ? 0.25 : 0) : 0)
    );
  }
  function balanced(c: Citation) {
    const sc = scopes?.get(c.paper.id);
    if (!sc) return true;
    const k = kind(c.paper.id);
    if (k === "application" || sc.usesMechanism <= 0.3) return false;
    if (focus && otherField(sc) && !fits(c.paper.id)) return false;
    if (
      k === "domain_transfer" &&
      !(focus && fits(c.paper.id)) &&
      chosen.some(
        (id) => kind(id) === "domain_transfer" && !(focus && fits(id)),
      )
    )
      return false;
    return true;
  }
  /** Core steps, or with a direction, steps in that direction. */
  const key = (id: string) => (focus ? fits(id) : kind(id) === "core");
  /** The best candidate; a key one first when the remaining slots are needed for them. */
  function prefer(ranked: Citation[]) {
    if (needsCore()) {
      const core = ranked.find((c) => key(c.paper.id));
      if (core) return core;
    }
    return ranked[0];
  }
  /** When the remaining slots are needed for key papers, they come first. */
  function needsCore() {
    const core = chosen.filter(key).length;
    return total() - steps.length <= Math.min(MIN_CORE, total()) - core;
  }
  function eligible(c: Citation) {
    if (!balanced(c)) return false;
    // JEV judged it off this line of work (or a survey/benchmark): not a timeline step.
    if (verdicts?.get(c.paper.id)?.band === "reject") return false;
    const so = simTo(c.paper.id, origin);
    if (so !== undefined && (so < SIM_FLOOR || so > SIM_CEILING)) return false;
    // Near copies of a chosen step (another version, a short paper) are skipped.
    return !chosen.some(
      (id) => (simTo(c.paper.id, vecs.get(id)?.vector) ?? 0) > SIM_CEILING,
    );
  }
  async function take(c: Citation, frontier: boolean, last: boolean) {
    chosen.push(c.paper.id);
    steps.push({ id: c.paper.id, frontier });
    if (!expand || last) return;
    // The next step may cite this one: add its citing papers to the pool.
    for (const n of await expand(c.paper.id).catch(() => [] as Citation[])) {
      const known = candidates.get(n.paper.id);
      const refs = [
        ...new Set([
          ...(known?.paper.refs || []),
          ...(n.paper.refs || []),
          c.paper.id,
        ]),
      ];
      candidates.set(n.paper.id, {
        ...(known || n),
        paper: { ...(known?.paper || n.paper), refs },
      });
    }
  }
  const buckets = bucketsFor(seed.year, now, purpose);
  const slotCount = buckets.reduce((a, b) => a + b.slots, 0);
  function total() {
    return slotCount;
  }
  for (const [bi, b] of buckets.entries()) {
    for (let k = 0; k < b.slots; k++) {
      const prev = chosen.at(-1) || seed.id;
      const ranked = [...candidates.values()]
        .filter(
          (c) =>
            c.paper.id !== seed.id &&
            !chosen.includes(c.paper.id) &&
            c.paper.year >= b.from &&
            c.paper.year <= b.to &&
            eligible(c),
        )
        .sort((x, y) => score(y, prev) - score(x, prev));
      const best = prefer(ranked);
      if (!best) break;
      await take(
        best,
        b.frontier,
        bi === buckets.length - 1 && k === b.slots - 1,
      );
    }
  }
  // Empty buckets: fill with the best remaining papers after the origin, by the same score.
  while (steps.length < total()) {
    const prev = chosen.at(-1) || seed.id;
    const ranked = [...candidates.values()]
      .filter(
        (c) =>
          c.paper.id !== seed.id &&
          !chosen.includes(c.paper.id) &&
          c.paper.year >= seed.year - 1 &&
          c.paper.year <= now &&
          eligible(c),
      )
      .sort((x, y) => score(y, prev) - score(x, prev));
    const best = prefer(ranked);
    if (!best) break;
    chosen.push(best.paper.id);
    steps.push({ id: best.paper.id, frontier: best.paper.year >= now - 1 });
  }
  pool.splice(0, pool.length, ...candidates.values());
  return steps;
}
