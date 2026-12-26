import { z } from "zod";
import { callJSON } from "../llm";
import { decide, jevEnabled } from "../jev";
import { search, referencesOf, papersById } from "../semanticScholar";
import { sameTitle } from "../titles";
import { get, set, hash } from "../cache";
import type { Paper } from "@/types";
import type { makeQueries } from "./queries";

/**
 * Finding the origin without trusting title words. Keyword search ranks papers whose title
 * contains the keyword (e.g. "Swin Transformer" for "Transformer"), so the origin is chosen
 * among three kinds of candidates: titles the LLM proposed, top search results, and their
 * common ancestors — papers most of the top results cite (counted in code). JEV (or the LLM
 * without a JEV key) then picks the one that introduced the concept.
 */
export type Origin = {
  seed: Paper;
  seedSource: "jev" | "llm" | "ancestor" | "llm-verified" | "fallback";
  englishTerm: string;
  /** Field the concept first appeared in, when JEV judged it. */
  domain?: string;
};
type Candidate = {
  paper: Paper;
  from: ("llm" | "search" | "ancestor")[];
  citedBy: number;
};

const ANCESTOR_SOURCES = 6;

export async function commonAncestors(top: Paper[], minCount = 2) {
  const counts = new Map<string, number>();
  for (const p of top.slice(0, ANCESTOR_SOURCES)) {
    try {
      for (const r of await referencesOf(p.id))
        counts.set(r.paperId, (counts.get(r.paperId) || 0) + 1);
    } catch (e) {
      console.warn("S2 references for ancestors", p.id, String(e));
    }
  }
  const ids = [...counts]
    .filter(([, n]) => n >= minCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id]) => id);
  const papers = ids.length ? await papersById(ids) : [];
  return papers.map((paper) => ({ paper, citedBy: counts.get(paper.id) || 0 }));
}

const pickSchema = z.object({
  pick: z.string().trim(),
  reason: z.string().catch(""),
});

async function pick(
  concept: string,
  context: string | undefined,
  rows: Candidate[],
): Promise<{ index: number; via: "jev" | "llm"; domain?: string } | null> {
  const keyed = rows.map((c, i) => ({
    key: "C" + (i + 1),
    title: c.paper.title,
    year: c.paper.year,
    abstract: c.paper.abstract.slice(0, 600),
    cited_by_top_results: c.citedBy,
  }));
  if (jevEnabled()) {
    const a = await decide(
      { concept, context: context || "", candidates: keyed },
      {
        origin_pick: {
          type: "choice",
          instructions:
            "candidates 중 '" +
            concept +
            "' 개념(또는 그 핵심 방법)을 처음 제안한 원조 논문. 최적화 기법·데이터셋처럼 여러 분야가 공통으로 인용하는 일반 논문은 원조가 아니다. context는 학생이 알고 싶은 후속 방향이며, 그 방향의 논문(예: 비전 Transformer)은 원조가 아니다",
          criteria: Object.fromEntries(
            keyed.map((k) => [k.key, { what: k.title + " (" + k.year + ")" }]),
          ),
        },
        origin_domain: {
          type: "choice",
          instructions: "'" + concept + "' 개념이 처음 나온 분야",
          criteria: {
            nlp: { what: "자연어 처리" },
            vision: { what: "컴퓨터 비전" },
            speech: { what: "음성" },
            general: { what: "특정 분야에 묶이지 않는 범용 학습 방법" },
          },
        },
      },
    );
    const choice = a?.origin_pick;
    if (
      choice?.type === "choice" &&
      (choice.probabilities?.[choice.choice] ?? 0) >= 0.4
    ) {
      const index = keyed.findIndex((k) => k.key === choice.choice);
      const d = a?.origin_domain;
      if (index >= 0)
        return {
          index,
          via: "jev",
          ...(d?.type === "choice" ? { domain: d.choice } : {}),
        };
    }
  }
  const out = await callJSON(
    "candidates 중 개념을 처음 제안한 원조 논문의 key를 고른다. 제목에 개념 단어가 들어 있는지가 아니라 초록 내용으로 판단한다. 다른 분야에 적용한 후속 논문(예: 비전에 적용한 Transformer)은 원조가 아니다. context는 학생이 알고 싶은 후속 방향일 수 있으며 원조 판단 기준이 아니다(같은 이름의 다른 개념을 가릴 때만 쓴다). cited_by_top_results는 검색 상위 논문들이 이 논문을 인용한 수다. {pick: key, reason}",
    JSON.stringify({ concept, context, candidates: keyed }),
    pickSchema,
  );
  const index = keyed.findIndex((k) => k.key === out?.pick);
  return index >= 0 ? { index, via: "llm" } : null;
}

export async function findOrigin(
  concept: string,
  context: string | undefined,
  plan: Awaited<ReturnType<typeof makeQueries>>,
): Promise<Origin | null> {
  const englishTerm = plan?.englishTerm || concept;
  const k =
    "origin-v2-" + hash(JSON.stringify([concept, context, plan, jevEnabled()]));
  const hit = await get<Origin>(k, 30);
  if (hit) return hit;
  const rows: Candidate[] = [];
  const add = (paper: Paper, from: Candidate["from"][number], citedBy = 0) => {
    const old = rows.find((r) => r.paper.id === paper.id);
    if (old) {
      old.from.push(from);
      old.citedBy = Math.max(old.citedBy, citedBy);
    } else rows.push({ paper, from: [from], citedBy });
  };
  for (const { title } of plan?.seedCandidates || []) {
    const hitTitle = (await search(title)).find((p) =>
      sameTitle(p.title, title),
    );
    if (hitTitle) add(hitTitle, "llm");
  }
  // A branch the student chose names its origin: no further search needed.
  const chosen = context?.match(/원조 논문:\s*(.+)$/)?.[1];
  const named = chosen && rows.find((r) => sameTitle(r.paper.title, chosen));
  if (named) {
    const result: Origin = {
      seed: named.paper,
      seedSource: "llm-verified",
      englishTerm,
    };
    await set(k, result);
    return result;
  }
  const top = await search(plan?.queries[0] || englishTerm);
  top.slice(0, 8).forEach((p) => add(p, "search"));
  for (const a of await commonAncestors(top))
    add(a.paper, "ancestor", a.citedBy);
  if (!rows.length) return null;
  const candidates = rows.slice(0, 14);
  const choice = await pick(concept, context, candidates);
  let result: Origin;
  if (choice)
    result = {
      seed: candidates[choice.index].paper,
      seedSource: choice.via,
      englishTerm,
      ...(choice.domain ? { domain: choice.domain } : {}),
    };
  else {
    // No model answered: an LLM-verified title, else the top search result. Shared ancestors
    // alone are not trusted here: generic papers (optimizers, datasets) are cited by everyone.
    const byLlm = candidates.find((c) => c.from.includes("llm"));
    const best =
      byLlm ||
      candidates.find((c) => c.from.includes("search")) ||
      candidates[0];
    result = {
      seed: best.paper,
      seedSource: byLlm ? "llm-verified" : "fallback",
      englishTerm,
    };
  }
  await set(k, result);
  return result;
}

const definitionSchema = z.object({ definition: z.string().trim().min(5) });
/**
 * One sentence on the core mechanism (not the name), so later judgements match papers that
 * use the mechanism even when their title never mentions the keyword.
 */
export async function defineMechanism(
  concept: string,
  context: string | undefined,
  seed: Paper,
) {
  const k =
    "definition-v1-" + hash(JSON.stringify([concept, context, seed.id]));
  const hit = await get<string>(k, 90);
  if (hit) return hit;
  const out = await callJSON(
    "원조 논문의 초록을 근거로 개념의 핵심 메커니즘을 한국어 한 문장으로 정의한다. context에 적힌 후속 방향과 상관없이 개념 자체의 메커니즘을 쓴다. 개념 이름이 아니라 작동 방식을 쓴다(예: 'Transformer = 순환 구조 없이 self-attention만으로 시퀀스를 처리하는 구조'). {definition}",
    JSON.stringify({
      concept,
      context,
      origin: { title: seed.title, abstract: seed.abstract.slice(0, 1500) },
    }),
    definitionSchema,
  );
  const definition =
    out?.definition || concept + ": " + seed.title + "에서 제안한 방법";
  if (out) await set(k, definition);
  return definition;
}
