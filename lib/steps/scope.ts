import { z } from "zod";
import { callJSON } from "../llm";
import type { Paper, Citation, Scope, ScopeKind, Domain, Focus } from "@/types";

/**
 * Scope of a candidate relative to the concept's mechanism: core (develops the mechanism),
 * domain_transfer (carries it to another field), application (uses it for one task).
 * JEV answers this with probabilities (lib/steps/judge.ts); without a JEV key the LLM
 * classifies in batches and its answer counts as probability 1.
 */
export const scopeKinds: ScopeKind[] = [
  "core",
  "domain_transfer",
  "application",
];
export const domains: Domain[] = [
  "nlp",
  "vision",
  "speech",
  "multimodal",
  "general",
];

const schema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        uses_mechanism: z.boolean().catch(false),
        scope: z
          .enum(["core", "domain_transfer", "application"])
          .catch("application"),
        domain: z
          .enum(["nlp", "vision", "speech", "multimodal", "general"])
          .catch("general"),
        fits_focus: z.boolean().optional().catch(undefined),
      }),
    )
    .catch([]),
});

export async function classifyScope(
  definition: string,
  origin: Paper,
  rows: Citation[],
  into: Map<string, Scope>,
  focus?: Focus | null,
) {
  const todo = rows.filter((c) => !into.has(c.paper.id));
  for (let i = 0; i < todo.length; i += 10) {
    const batch = todo.slice(i, i + 10);
    const out = await callJSON(
      "각 논문이 개념 정의의 메커니즘을 쓰거나 개선하는지 초록으로 판단한다. 제목에 개념 이름이 있는지는 기준이 아니다. " +
        "scope: core(메커니즘 자체를 발전시킴) / domain_transfer(메커니즘을 다른 분야로 확장) / application(특정 과제에 그대로 적용). " +
        "domain: nlp / vision / speech / multimodal / general(분야 무관한 효율화·이론). " +
        (focus
          ? "fits_focus: 논문이 학생이 알고 싶은 방향(direction)에 해당하면 true. "
          : "") +
        "{items:[{id,uses_mechanism,scope,domain" +
        (focus ? ",fits_focus" : "") +
        "}]}",
      JSON.stringify({
        definition,
        ...(focus ? { direction: focus.aspect + " (" + focus.text + ")" } : {}),
        origin: { title: origin.title, year: origin.year },
        papers: batch.map((c, k) => ({
          id: "P" + (k + 1),
          title: c.paper.title,
          year: c.paper.year,
          abstract: (c.paper.abstract || c.paper.tldr || "").slice(0, 900),
        })),
      }),
      schema,
    );
    batch.forEach((c, k) => {
      const r = out?.items.find((x) => x.id === "P" + (k + 1));
      if (!r) return;
      into.set(c.paper.id, {
        usesMechanism: r.uses_mechanism ? 1 : 0,
        scope: Object.fromEntries(
          scopeKinds.map((s) => [s, s === r.scope ? 1 : 0]),
        ) as Record<ScopeKind, number>,
        domain: r.domain,
        source: "llm",
        ...(focus && r.fits_focus !== undefined
          ? { fitsFocus: r.fits_focus ? 1 : 0 }
          : {}),
      });
    });
  }
  return into;
}

export const scopeOf = (s?: Scope) =>
  s
    ? (scopeKinds.reduce(
        (a, b) => (s.scope[b] > s.scope[a] ? b : a),
        "core",
      ) as ScopeKind)
    : undefined;
