import { z } from "zod";
import { callJSON } from "../llm";
import { get, set, hash } from "../cache";
import type { Paper, RelatedPaper, Provider, Citation } from "@/types";

const schema = z.object({
  items: z.array(z.object({ id: z.string(), ko: z.string() })).max(5),
});

/** Why a paper is in the list, so the reader knows how much to trust it. */
export function reason(
  p: Paper,
  provider: Provider,
  followups: Citation[],
): RelatedPaper["why"] {
  if (provider === "keyword") return "keyword";
  const c = followups.find((f) => f.paper.id === p.id);
  if (!c) return "keyword";
  if (c.proposedBy === "llm") return c.cites ? "cites" : "llm-unverified";
  return c.cites === false ? "llm-unverified" : "cites";
}

/** One Korean line per paper (first five only), written from the abstract alone. */
export async function describeRelated(papers: RelatedPaper[]) {
  const head = papers.slice(0, 5).filter((p) => p.abstract);
  if (!head.length || !process.env.LLM_API_KEY) return papers;
  const key = "related-ko-v1-" + hash(head.map((p) => p.id).join(","));
  let lines = await get<Record<string, string>>(key, 30);
  if (!lines) {
    const out = await callJSON(
      "각 논문의 초록만 근거로 이 논문이 무엇을 했는지 한국어 한 문장(30자 이내)으로 쓴다. 근거가 없으면 빈 문자열. 비유 금지. {items:[{id,ko}]}",
      JSON.stringify(
        head.map(({ id, title, abstract }) => ({
          id,
          title,
          abstract: abstract.slice(0, 1200),
        })),
      ),
      schema,
    );
    if (!out) return papers;
    lines = Object.fromEntries(
      out.items
        .filter((x) => head.some((p) => p.id === x.id))
        .map((x) => [x.id, x.ko.trim().slice(0, 40)]),
    );
    await set(key, lines);
  }
  return papers.map((p) => (lines![p.id] ? { ...p, ko: lines![p.id] } : p));
}
