import { z } from "zod";
import { callJSON } from "../llm";
import { get, set, hash } from "../cache";
import type { Paper, RelatedPaper, Citation } from "@/types";

const schema = z.object({
  items: z.array(z.object({ id: z.string(), ko: z.string() })).max(5),
});

/** Why a paper is in the list, so the reader knows how much to trust it. */
export function reason(p: Paper, followups: Citation[]): RelatedPaper["why"] {
  const c = followups.find((f) => f.paper.id === p.id);
  if (!c) return "keyword";
  if (
    c.proposedBy === "similar" ||
    c.proposedBy === "recent" ||
    c.proposedBy === "survey"
  )
    return "similar";
  if (c.proposedBy === "graph")
    return c.paper.refs?.length ? "cites" : "similar";
  if (c.proposedBy === "llm") return c.cites ? "cites" : "llm-unverified";
  return c.cites === false ? "llm-unverified" : "cites";
}

/** One Korean line per paper (first five only), written from the abstract alone. */
export async function describeRelated(papers: RelatedPaper[]) {
  const head = papers.slice(0, 5).filter((p) => p.abstract);
  if (!head.length || !process.env.LLM_API_KEY) return papers;
  const key = "related-ko-v2-" + hash(head.map((p) => p.id).join(","));
  let lines = await get<Record<string, string>>(key, 30);
  if (!lines) {
    // Short aliases (P1…): models do not copy 40-character S2 IDs reliably.
    const out = await callJSON(
      "각 논문의 초록만 근거로 이 논문이 무엇을 했는지 한국어 한 문장(30자 이내)으로 쓴다. 근거가 없으면 빈 문자열. 비유 금지. {items:[{id,ko}]}",
      JSON.stringify(
        head.map(({ title, abstract }, i) => ({
          id: "P" + (i + 1),
          title,
          abstract: abstract.slice(0, 1200),
        })),
      ),
      schema,
    );
    if (!out) return papers;
    lines = Object.fromEntries(
      head.flatMap((p, i) => {
        const ko = out.items.find((x) => x.id === "P" + (i + 1))?.ko.trim();
        return ko ? [[p.id, ko.slice(0, 40)]] : [];
      }),
    );
    await set(key, lines);
  }
  return papers.map((p) => (lines![p.id] ? { ...p, ko: lines![p.id] } : p));
}
